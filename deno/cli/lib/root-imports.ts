import { compare } from '@std/semver/compare'
import { equals } from '@std/semver/equals'
import { format } from '@std/semver/format'
import { satisfies } from '@std/semver/satisfies'
import { tryParse } from '@std/semver/try-parse'
import { tryParseRange } from '@std/semver/try-parse-range'
import type { Range, SemVer } from '@std/semver/types'

/**
 * A clone keeps no package pins of its own: the project's root `deno.json`
 * holds every package a cloned generator imports, so one project has one
 * version of each. This module plans those entries before any file is
 * written.
 *
 * The rule is the one `planCorePin` has for core. For each package that a
 * generator of the command imports:
 * - the pins that count are the ones of the generators the command clones,
 *   and the ones a local generator that stays has in its own `deno.json`:
 *   in its record (`clone-record.ts`) or in its `imports`. An exact pin
 *   (`1.5.0`) accepts what `^1.5.0` accepts, unless it is in `imports`:
 *   Deno then runs that version for the generator, so it accepts only itself;
 * - the root's own pin is not one of them. It stays when it satisfies them
 *   all, and it is replaced when it does not: an earlier clone wrote it, and
 *   that clone can be the one the command replaces;
 * - the root gets the highest version that satisfies them all, as an exact
 *   pin unless every pin has the same text. When there is none, the command
 *   stops.
 *
 * A package that only a generator that stays imports is not planned: the
 * command does not change what it found there.
 *
 * `@skmtc/core` is not planned here: `planCorePin` in `stack-core.ts` owns it.
 */

/**
 * Names that a clone never gives the root: the CLI itself chooses the
 * project's core, worker and server.
 */
const CLI_OWNED = ['@skmtc/core', '@skmtc/worker', '@skmtc/server']

/** `jsr:@scope/name@<version or range>` or `npm:name@<version or range>`, with no subpath. */
const versionedPin = /^(jsr|npm):(@[^/@]+\/[^/@]+|[^/@]+)@([^/]+)$/

type Pin = {
  raw: string
  /** `jsr:@scope/name`: two pins of one name must agree on it. */
  source: string
  /** `@scope/name`, with no scheme. */
  packageName: string
  /** One for each part of the range that has a lower bound (`^1 || ^3` has two, `<2` has none). */
  lowers: SemVer[]
  range: Range
  /** One version, and not a range. */
  isExact: boolean
  /** `*`, `x` or nothing: the pin accepts each version, so it decides nothing. */
  isAny: boolean
}

/** The version texts that accept each version. */
const ANY_VERSION = ['*', 'x', 'X', '']

/** A part that is not a number is the lowest one, 0: a wildcard parses to such parts. */
const toNumber = (part: number): number => (Number.isNaN(part) ? 0 : part)

const toLowers = (range: Range): SemVer[] =>
  range.flatMap(comparators =>
    comparators
      .flatMap(({ operator, major, minor, patch, prerelease = [] }) =>
        operator === undefined || operator === '>=' || operator === '='
          ? [{ major: toNumber(major), minor: toNumber(minor), patch: toNumber(patch), prerelease, build: [] }]
          : []
      )
      .slice(0, 1)
  )

/**
 * `undefined` for a value the CLI does not plan: a path, a URL, a pin with a
 * subpath. With `live`, an exact pin accepts only itself.
 */
const toPin = (raw: string, live = false): Pin | undefined => {
  const match = raw.match(versionedPin)

  if (match === null) {
    return undefined
  }

  const [, scheme, packageName, version] = match
  const isExact = tryParse(version) !== undefined
  const range = tryParseRange(isExact && !live ? `^${version}` : version)

  return range === undefined
    ? undefined
    : {
        raw,
        source: `${scheme}:${packageName}`,
        packageName,
        lowers: toLowers(range),
        range,
        isExact,
        isAny: ANY_VERSION.includes(version.trim())
      }
}

/**
 * Whether an import of a generator goes to the project's root `deno.json`:
 * a `jsr:` or `npm:` pin of a whole package, under the name of that package.
 *
 * The rest stays in the generator's own `deno.json`, where it applies to
 * that generator only:
 * - a path, a URL or a pin with a subpath (a path is relative to its file);
 * - a name that is not the package's (`"x": "npm:y@1"`): in the root it
 *   would change what `x` is for the project's other generators;
 * - core, worker and server, which the CLI chooses.
 */
export const isRootPackage = (name: string, raw: string): boolean =>
  toPin(raw)?.packageName === name && !CLI_OWNED.includes(name)

/** One name that no version satisfies, with every pin of it. */
export type ImportConflict = {
  name: string
  pins: { from: string; pin: string }[]
}

export type RootImportsPlan =
  | {
      type: 'set'
      /** The entries to write into the root: new names, and names that move to another version. */
      imports: Record<string, string>
    }
  | { type: 'conflict'; conflicts: ImportConflict[] }

/** The package pins of one generator, as import-map entries. */
export type GeneratorImports = {
  generatorId: string
  imports: Record<string, string>
  /**
   * The pins are in the `imports` of the generator's own `deno.json`, so
   * Deno reads them before the root's. An exact one is then the version that
   * runs for this generator, and it accepts only itself: with another
   * version in the root, the project would run two.
   */
  live?: boolean
}

type PlanRootImportsArgs = {
  /** The `imports` of the project's root `deno.json`. */
  current: Record<string, string>
  /** The generators the command clones. Each package they import is planned. */
  cloning: GeneratorImports[]
  /**
   * The local generators that stay, with the pins of their own `deno.json`.
   * A pin of a package that is planned counts. Their other pins do not: the
   * command does not plan a package that none of its generators imports.
   */
  staying: GeneratorImports[]
}

type Needed = { name: string; from: string; pin: Pin }

type PlanNameArgs = {
  name: string
  /** The root's entry for the name. */
  rootRaw: string | undefined
  needed: Needed[]
}

const planName = ({ name, rootRaw, needed }: PlanNameArgs): { value?: string; conflict?: ImportConflict } => {
  const rootPin = rootRaw === undefined ? undefined : toPin(rootRaw)

  // A root entry the CLI does not plan (a path, a URL) is the user's: it stays.
  if (rootRaw !== undefined && rootPin === undefined) {
    return {}
  }

  const all = needed.map(({ pin }) => pin)
  const toConflict = (): ImportConflict => ({ name, pins: needed.map(({ from, pin }) => ({ from, pin: pin.raw })) })

  if (all.some(({ source }) => source !== all[0].source)) {
    return { conflict: toConflict() }
  }

  // A root pin of another registry is another package: it is replaced.
  const sameSourceRoot = rootPin?.source === all[0].source ? rootPin : undefined

  // A pin that accepts each version decides nothing: the others do. With
  // only such pins, the root's own entry stays, or the pin's text is written.
  const pins = all.filter(({ isAny }) => !isAny)

  if (pins.length === 0) {
    return { value: sameSourceRoot?.raw ?? all[0].raw }
  }

  // The root's bounds are first, so the root wins a tie.
  const [first] = pins
  const chosen = [...(sameSourceRoot?.lowers ?? []), ...pins.flatMap(({ lowers }) => lowers)]
    .filter(version => pins.every(({ range }) => satisfies(version, range)))
    .reduce<SemVer | undefined>(
      (best, version) => (best === undefined || compare(version, best) > 0 ? version : best),
      undefined
    )
  const isOneText = pins.every(({ raw }) => raw === first.raw)

  // No bound to choose from, as for `<2`: the one text that every pin has is
  // all there is to write. With more than one text, nothing is known to fit.
  if (chosen === undefined) {
    return isOneText ? { value: first.raw } : { conflict: toConflict() }
  }

  // A text is kept only when it cannot resolve outside what the pins accept:
  // the root's own exact pin, or the one text that every pin has. Any other
  // range can resolve above the version that was checked.
  if (sameSourceRoot?.isExact === true && equals(sameSourceRoot.lowers[0], chosen)) {
    return { value: sameSourceRoot.raw }
  }

  if (isOneText && first.lowers.some(lower => equals(lower, chosen))) {
    return { value: first.raw }
  }

  return { value: `${first.source}@${format(chosen)}` }
}

/** The root entries for the packages that the cloned generators import. Writes nothing. */
export const planRootImports = ({ current, cloning, staying }: PlanRootImportsArgs): RootImportsPlan => {
  const toNeeded = ({ generatorId, imports, live }: GeneratorImports): Needed[] =>
    Object.entries(imports).flatMap(([name, raw]) => {
      const pin = isRootPackage(name, raw) ? toPin(raw, live) : undefined
      return pin === undefined ? [] : [{ name, from: generatorId, pin }]
    })

  const fromCloning = cloning.flatMap(toNeeded)
  const fromStaying = staying.flatMap(toNeeded)
  const names = Array.from(new Set(fromCloning.map(({ name }) => name))).sort()

  const planned = names.map(name => ({
    name,
    ...planName({
      name,
      rootRaw: current[name],
      needed: [...fromStaying, ...fromCloning].filter(entry => entry.name === name)
    })
  }))

  const conflicts = planned.flatMap(({ conflict }) => (conflict === undefined ? [] : [conflict]))

  if (conflicts.length > 0) {
    return { type: 'conflict', conflicts }
  }

  return {
    type: 'set',
    imports: Object.fromEntries(
      planned.flatMap(({ name, value }) => (value === undefined || value === current[name] ? [] : [[name, value]]))
    )
  }
}

/**
 * Two generators in one project need versions of a package that no one
 * version satisfies. One project has one version of each package, so the
 * command stops before it writes a file.
 */
export class ImportConflictError extends Error {
  readonly conflicts: ImportConflict[]

  constructor(conflicts: ImportConflict[]) {
    super(
      [
        'No one version satisfies every generator in this project, and one project has one version of each package:',
        ...conflicts.flatMap(({ name, pins }) => pins.map(({ from, pin }) => `  ${name}: ${from} has ${pin}`)),
        'Clone versions of these generators that agree. For a local generator, change the pin in its own deno.json.'
      ].join('\n')
    )
    this.name = 'ImportConflictError'
    this.conflicts = conflicts
  }
}
