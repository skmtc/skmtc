#!/usr/bin/env -S deno run --allow-read --allow-env --allow-net --allow-run=git
/**
 * Version check: fail a branch whose changed package will not ship.
 *
 * Two branches that each run `deno task bump core` from the same base pick
 * the same version, and merging main into the second one shows no conflict.
 * The Publish workflow then finds that version already on JSR and publishes
 * nothing. This check fails such a branch before it merges.
 *
 * It also fails a branch that moves a package's `@skmtc/*` range to a new
 * breaking line (`^0.84.0` to `^0.85.0`) while the package itself stays on
 * its own line. A caret range on that package would bring the breaking
 * dependency to old users. `deno task bump` never writes such a version.
 *
 * Usage:
 *   deno task version-check --base origin/main
 *
 * CI runs it on every pull request with the base commit of the pull request,
 * and the Publish workflow runs it after each merge to main with the commit
 * main was at before the push. It needs the network (the registry lookup)
 * and git history back to the merge base, so it is not part of
 * `deno task check`.
 */

import { dirname, fromFileUrl, join, relative, SEPARATOR } from '@std/path'
import { lessThan, parse } from '@std/semver'
import {
  discoverWorkspace,
  isPublished,
  toBreakingLevel,
  toBreakingLine,
  toDepRange,
  toJsrUrl,
  toWorkspaceDep,
  type WorkspacePackage
} from './release.ts'
import { runGit } from './run-git.ts'

export type VersionCheckPackage = Pick<WorkspacePackage, 'name' | 'version' | 'private'> & {
  /** Directory relative to the workspace root, with `/` separators: `core`. */
  directory: string
}

/**
 * Whether a changed file counts as a change to the package that ships.
 * `deno.json` is left out because a cascade bump changes only that;
 * test files are left out because they do not change what users get.
 * Everything else counts, README and docs included, because JSR ships them.
 */
export const isShippedChange = (directory: string, file: string): boolean => {
  if (!file.startsWith(`${directory}/`)) return false
  const segments = file.slice(directory.length + 1).split('/')
  const fileName = segments[segments.length - 1]
  if (segments.length === 1 && fileName === 'deno.json') return false
  if (fileName.endsWith('.test.ts') || fileName.endsWith('.test.tsx')) return false
  return !segments.slice(0, -1).some(segment => segment === 'test' || segment === 'tests')
}

export type VersionProblemsInput = {
  packages: readonly VersionCheckPackage[]
  /** Files changed since the merge base, relative to the workspace root. */
  changedFiles: readonly string[]
  /** Each package's version at the base; absent for a package the base does not have. */
  baseVersions: ReadonlyMap<string, string>
  /** `name@version` strings already published on the registry. */
  published: ReadonlySet<string>
}

/**
 * One line per publishable package that changed but will not ship: its
 * version equals the base's, is lower than the base's, or is already on the
 * registry. Each line names the command that fixes it.
 */
export const toVersionProblems = ({
  packages,
  changedFiles,
  baseVersions,
  published
}: VersionProblemsInput): string[] =>
  packages.flatMap(pkg => {
    if (pkg.private) return []
    if (!changedFiles.some(file => isShippedChange(pkg.directory, file))) return []

    const fix = `run \`deno task bump ${pkg.directory}\``
    const baseVersion = baseVersions.get(pkg.name)
    if (baseVersion === pkg.version) {
      return [`${pkg.name}: files changed but version ${pkg.version} equals the base's; ${fix}`]
    }
    if (baseVersion !== undefined && lessThan(parse(pkg.version), parse(baseVersion))) {
      return [`${pkg.name}: version ${pkg.version} is lower than the base's ${baseVersion}; ${fix}`]
    }
    if (published.has(`${pkg.name}@${pkg.version}`)) {
      return [`${pkg.name}: version ${pkg.version} is already published on JSR; ${fix}`]
    }
    return []
  })

/** The parts of a package's `deno.json` that decide its breaking line. */
export type VersionedImports = Pick<WorkspacePackage, 'version' | 'imports'>

/** A workspace package as {@link toRangeProblems} reads it. */
export type RangeCheckPackage = VersionedImports & Pick<VersionCheckPackage, 'name' | 'directory'>

/** What {@link toRangeProblems} compares. */
export type RangeProblemsInput = {
  packages: readonly RangeCheckPackage[]
  /** Each package at the base; absent for a package the base does not have. */
  basePackages: ReadonlyMap<string, VersionedImports>
}

/** A dependency whose range left the breaking line it had at the base. */
type MovedRange = { dependency: string; from: string; to: string }

/** The dependencies of a package that moved to a new breaking line, one entry each. */
const toMovedRanges = (
  imports: Record<string, string>,
  baseImports: Record<string, string>,
  names: ReadonlySet<string>
): MovedRange[] => {
  const moved = new Map<string, MovedRange>()
  for (const value of Object.values(imports)) {
    const dependency = toWorkspaceDep(value, names)
    if (dependency === null) continue

    const to = toDepRange(value)
    const baseRanges = Object.values(baseImports)
      .filter(baseValue => toWorkspaceDep(baseValue, names) === dependency)
      .map(toDepRange)
    const isMoved = baseRanges.every(from => toBreakingLine(from) !== toBreakingLine(to))
    if (baseRanges.length > 0 && isMoved) {
      moved.set(dependency, { dependency, from: baseRanges[0], to })
    }
  }
  return [...moved.values()]
}

/**
 * One line per `@skmtc/*` range that moved to a new breaking line while its
 * package stayed on its own line. Private packages count too, because they
 * follow the same cascade rule. All the packages that need the same level
 * share one command: a command for each would bump a common dependent twice.
 */
export const toRangeProblems = ({ packages, basePackages }: RangeProblemsInput): string[] => {
  const names = new Set(packages.map(pkg => pkg.name))
  const failing = packages.flatMap(pkg => {
    const base = basePackages.get(pkg.name)
    if (!base || toBreakingLine(base.version) !== toBreakingLine(pkg.version)) return []
    const moved = toMovedRanges(pkg.imports, base.imports, names)
    return moved.length > 0 ? [{ pkg, base, moved, level: toBreakingLevel(pkg.version) }] : []
  })

  return failing.flatMap(({ pkg, base, moved, level }) => {
    const directories = failing
      .filter(other => other.level === level)
      .map(other => other.pkg.directory)
      .join(' ')
    return moved.map(
      ({ dependency, from, to }) =>
        `${pkg.name}: range of ${dependency} moved from ${from} to ${to}, a breaking change, ` +
        `but the version moved only from ${base.version} to ${pkg.version}; ` +
        `run \`deno task bump ${directories} --${level}\``
    )
  })
}

export const parseVersionCheckArgs = (args: readonly string[]): { base: string } => {
  const index = args.indexOf('--base')
  const base = index === -1 ? undefined : args[index + 1]
  if (!base || base.startsWith('--') || args.length !== 2) {
    throw new Error('Usage: deno task version-check --base <ref>')
  }
  return { base }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The package's version and imports at `ref`, or `undefined` when it has no version there. */
const readPackageAt = async (
  rootDir: string,
  ref: string,
  directory: string
): Promise<VersionedImports | undefined> => {
  const path = `${directory}/deno.json`
  const listed = await runGit(rootDir, ['ls-tree', '--name-only', ref, '--', path])
  if (listed.trim() === '') return undefined
  const config: unknown = JSON.parse(await runGit(rootDir, ['show', `${ref}:./${path}`]))
  if (!isRecord(config) || config.version === undefined) return undefined
  const imports = isRecord(config.imports) ? config.imports : {}
  return {
    version: String(config.version),
    imports: Object.fromEntries(
      Object.entries(imports).map(([key, value]): [string, string] => [key, String(value)])
    )
  }
}

export const versionCheck = async (): Promise<string[]> => {
  const { base } = parseVersionCheckArgs(Deno.args)
  const rootDir = join(dirname(fromFileUrl(import.meta.url)), '..')
  const jsrUrl = toJsrUrl()

  const packages: (VersionCheckPackage & RangeCheckPackage)[] = (
    await discoverWorkspace(rootDir)
  ).map(pkg => ({
    name: pkg.name,
    version: pkg.version,
    private: pkg.private,
    imports: pkg.imports,
    directory: relative(rootDir, pkg.dir).split(SEPARATOR).join('/')
  }))

  // `base...HEAD` diffs from the merge base, so a stale branch does not
  // count main's newer commits as its own changes. `--no-renames` lists both
  // sides of a move, so the package a file left counts as changed too.
  const changedFiles = (
    await runGit(rootDir, ['diff', '--name-only', '--no-renames', '--relative', `${base}...HEAD`])
  )
    .split('\n')
    .filter(line => line !== '')

  const basePackages = new Map<string, VersionedImports>()
  const published = new Set<string>()
  for (const pkg of packages) {
    const basePackage = await readPackageAt(rootDir, base, pkg.directory)
    if (basePackage) basePackages.set(pkg.name, basePackage)
    if (!pkg.private && (await isPublished(jsrUrl, pkg.name, pkg.version))) {
      published.add(`${pkg.name}@${pkg.version}`)
    }
  }

  const baseVersions = new Map([...basePackages].map(([name, { version }]) => [name, version]))
  return [
    ...toVersionProblems({ packages, changedFiles, baseVersions, published }),
    ...toRangeProblems({ packages, basePackages })
  ]
}

if (import.meta.main) {
  try {
    const problems = await versionCheck()
    if (problems.length > 0) {
      console.error(`Version check failed:\n${problems.map(line => `  ${line}`).join('\n')}`)
      Deno.exit(1)
    }
    console.log(
      'Version check passed: every changed package has a version that will publish, ' +
        'and no version hides a breaking dependency.'
    )
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)
    Deno.exit(1)
  }
}
