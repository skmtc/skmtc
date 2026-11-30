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
 *   and the ones a local generator that stays has in its own `deno.json`.
 *   An exact pin (`1.5.0`) accepts what `^1.5.0` accepts;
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

/** The lowest version of one part of a range. */
type Lower = {
  version: SemVer
  /** From `*` or `1.x`: a part of it was not a number, so no pin names this version. */
  isWildcard: boolean
}

type Pin = {
  raw: string
  /** `jsr:@scope/name`: two pins of one name must agree on it. */
  source: string
  /** `@scope/name`, with no scheme. */
  packageName: string
  /** One for each part of the range that has a lower bound (`^1 || ^3` has two, `<2` has none). */
  lowers: Lower[]
  range: Range
  /** One version, and not a range. */
  isExact: boolean
}

const toLowers = (range: Range): Lower[] =>
  range.flatMap(comparators =>
    comparators
      .flatMap(({ operator, major, minor, patch, prerelease = [] }) => {
        const parts = [major, minor, patch]
        const [lowMajor, lowMinor, lowPatch] = parts.map(part => (Number.isNaN(part) ? 0 : part))

        return operator === undefined || operator === '>=' || operator === '='
          ? [
              {
                version: { major: lowMajor, minor: lowMinor, patch: lowPatch, prerelease, build: [] },
                isWildcard: parts.some(Number.isNaN)
              }
            ]
          : []
      })
      .slice(0, 1)
  )

/** `undefined` for a value the CLI does not plan: a path, a URL, a pin with a subpath. */
const toPin = (raw: string): Pin | undefined => {
  const match = raw.match(versionedPin)

  if (match === null) {
    return undefined
  }

  const [, scheme, packageName, version] = match
  const isExact = tryParse(version) !== undefined
  const range = tryParseRange(isExact ? `^${version}` : version)

  return range === undefined
    ? undefined
    : { raw, source: `${scheme}:${packageName}`, packageName, lowers: toLowers(range), range, isExact }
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

  const pins = needed.map(({ pin }) => pin)
  const [first] = pins
  const toConflict = (): ImportConflict => ({ name, pins: needed.map(({ from, pin }) => ({ from, pin: pin.raw })) })

  if (pins.some(({ source }) => source !== first.source)) {
    return { conflict: toConflict() }
  }

  // A root pin of another registry is another package: it is replaced. The
  // root's bounds are first, so the root wins a tie.
  const sameSourceRoot = rootPin?.source === first.source ? rootPin : undefined
  const chosen = [...(sameSourceRoot?.lowers ?? []), ...pins.flatMap(({ lowers }) => lowers)]
    .filter(({ version }) => pins.every(({ range }) => satisfies(version, range)))
    .reduce<Lower | undefined>(
      (best, lower) => (best === undefined || compare(lower.version, best.version) > 0 ? lower : best),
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
  if (sameSourceRoot?.isExact === true && equals(sameSourceRoot.lowers[0].version, chosen.version)) {
    return { value: sameSourceRoot.raw }
  }

  if (isOneText && first.lowers.some(({ version }) => equals(version, chosen.version))) {
    return { value: first.raw }
  }

  // Every pin is a wildcard, so each accepts any version, and no pin names
  // one that exists: a pin's own text, not `0.0.0`.
  return { value: chosen.isWildcard ? first.raw : `${first.source}@${format(chosen.version)}` }
}

/** The root entries for the packages that the cloned generators import. Writes nothing. */
export const planRootImports = ({ current, cloning, staying }: PlanRootImportsArgs): RootImportsPlan => {
  const toNeeded = ({ generatorId, imports }: GeneratorImports): Needed[] =>
    Object.entries(imports).flatMap(([name, raw]) => {
      const pin = isRootPackage(name, raw) ? toPin(raw) : undefined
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
