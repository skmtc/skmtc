import { compare } from '@std/semver/compare'
import { satisfies } from '@std/semver/satisfies'
import { tryParse } from '@std/semver/try-parse'
import { tryParseRange } from '@std/semver/try-parse-range'
import type { Range, SemVer } from '@std/semver/types'

/**
 * A clone keeps no imports of its own: the project's root `deno.json` holds
 * every package a cloned generator imports, so one project has one version
 * of each. This module plans those entries before any file is written.
 *
 * The rule, for each name: the root keeps the highest version that every
 * pin of the name accepts. An exact pin (`1.5.0`) accepts what `^1.5.0`
 * accepts. When no version fits them all, the command stops.
 *
 * `@skmtc/core` is not planned here: `planCorePin` in `stack-core.ts` owns it.
 */

const CORE = '@skmtc/core'

/** `jsr:@scope/name@<version or range>` or `npm:name@<version or range>`, with no subpath. */
const versionedPin = /^((?:jsr|npm):(?:@[^/@]+\/[^/@]+|[^/@]+))@([^/]+)$/

type Pin = {
  raw: string
  /** `jsr:@scope/name`: two pins of one name must agree on it. */
  packageName: string
  /** The lowest version the pin accepts. */
  lowest: SemVer
  range: Range
}

const toLowest = (range: Range): SemVer | undefined =>
  range
    .flatMap(comparators =>
      comparators.flatMap(({ operator, major, minor, patch, prerelease = [] }) =>
        operator === undefined || operator === '>=' || operator === '='
          ? [{ major, minor, patch, prerelease, build: [] }]
          : []
      )
    )
    .sort(compare)[0]

/**
 * Whether an import-map value is one the root can hold for the project: a
 * `jsr:` or `npm:` pin of a whole package. A path, a URL or a pin with a
 * subpath stays in the `deno.json` of the clone that has it: a path is
 * relative to that file.
 */
export const isPackagePin = (raw: string): boolean => toPin(raw) !== undefined

/** `undefined` for a value the CLI does not plan: a path, a URL, a pin with a subpath. */
const toPin = (raw: string): Pin | undefined => {
  const match = raw.match(versionedPin)

  if (match === null) {
    return undefined
  }

  const [, packageName, version] = match
  const range = tryParseRange(tryParse(version) === undefined ? version : `^${version}`)
  const lowest = range === undefined ? undefined : toLowest(range)

  return range === undefined || lowest === undefined ? undefined : { raw, packageName, lowest, range }
}

/** One name that no version satisfies, with every pin of it. */
export type ImportConflict = {
  name: string
  pins: { from: string; pin: string }[]
}

export type RootImportsPlan =
  | {
      type: 'set'
      /** The entries to write into the root: new names, and names that move to a higher version. */
      imports: Record<string, string>
    }
  | { type: 'conflict'; conflicts: ImportConflict[] }

/** The packages one cloned generator imports, as import-map entries. */
export type ClonedImports = {
  generatorId: string
  imports: Record<string, string>
}

type PlanRootImportsArgs = {
  /** The `imports` of the project's root `deno.json`. */
  current: Record<string, string>
  adding: ClonedImports[]
}

type Candidate = { from: string; raw: string; pin: Pin | undefined }

const ROOT = 'the project deno.json'

const planName = (name: string, candidates: Candidate[]): { value?: string; conflict?: ImportConflict } => {
  const [first] = candidates
  const pins = candidates.flatMap(({ pin }) => (pin === undefined ? [] : [pin]))

  // A root entry the CLI does not plan (a path, a URL) is the user's: it stays.
  if (first.from === ROOT && first.pin === undefined) {
    return {}
  }

  // Every pin of the name is the same text: no version to choose.
  if (candidates.every(({ raw }) => raw === first.raw)) {
    return { value: first.raw }
  }

  const toConflict = (): ImportConflict => ({
    name,
    pins: candidates.map(({ from, raw }) => ({ from, pin: raw }))
  })

  if (pins.length !== candidates.length || pins.some(({ packageName }) => packageName !== pins[0].packageName)) {
    return { conflict: toConflict() }
  }

  // The first pin wins a tie, so the root keeps its own text.
  const highest = pins.reduce((best, pin) => (compare(pin.lowest, best.lowest) > 0 ? pin : best))

  return pins.every(({ range }) => satisfies(highest.lowest, range))
    ? { value: highest.raw }
    : { conflict: toConflict() }
}

/** The root entries for the packages that a set of clones imports. Writes nothing. */
export const planRootImports = ({ current, adding }: PlanRootImportsArgs): RootImportsPlan => {
  const names = Array.from(
    new Set(adding.flatMap(({ imports }) => Object.keys(imports)).filter(name => name !== CORE))
  ).sort()

  const planned = names.map(name => {
    const root = current[name] === undefined ? [] : [{ from: ROOT, raw: current[name] }]
    const added = adding.flatMap(({ generatorId, imports }) =>
      imports[name] === undefined ? [] : [{ from: generatorId, raw: imports[name] }]
    )

    return { name, ...planName(name, [...root, ...added].map(item => ({ ...item, pin: toPin(item.raw) }))) }
  })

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
        'Clone versions of these generators that agree, or change the pin in the project deno.json.'
      ].join('\n')
    )
    this.name = 'ImportConflictError'
    this.conflicts = conflicts
  }
}
