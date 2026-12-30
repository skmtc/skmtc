#!/usr/bin/env -S deno run --allow-read --allow-write
/**
 * Bump: raise the `version` of the package(s) you directly changed and
 * cascade that across the whole `deno/` workspace — every dependent has its
 * `@skmtc/*` import ranges rewritten to `^<new version>` and its own version
 * bumped, in dependency order.
 *
 * This is the planning half of the release cascade (`.scripts/release.ts`)
 * with NO registry check and NO publish step: it only edits `deno.json`
 * files. CI publishes (the `Publish` workflow runs `deno task release`,
 * which then sees these bumped versions as not-yet-on-registry and ships
 * them).
 *
 * Usage:
 *   deno task bump core               # 0.20.0 -> 0.20.1 (patch, default)
 *   deno task bump core --minor       # 0.20.0 -> 0.21.0
 *   deno task bump cli core --major   # bump several at once
 *   deno task bump core --dry-run     # print the plan, write nothing
 *
 * A package may be named by its workspace directory (`core`) or its full
 * package name (`@skmtc/core`). Explicitly-named packages bump by the chosen
 * level. A cascaded dependent gets a patch, or a breaking bump when one of
 * its dependencies moved to a new breaking line (a minor before 1.0, then a
 * major). A package with more than one reason to bump gets the largest. The
 * release cascade uses the same rule: `toCascadeStep` in `release.ts`.
 */

import { basename, dirname, fromFileUrl, join } from '@std/path'
import {
  applyPlan,
  type BumpLevel,
  discoverWorkspace,
  incrementVersion,
  type PlannedRelease,
  toCascadeStep,
  toDependencyOrder,
  type WorkspacePackage
} from './release.ts'

/** The bump levels, smallest first. */
const BUMP_LEVELS: readonly BumpLevel[] = ['patch', 'minor', 'major']

/**
 * Plan a bump cascade. `targets` maps an explicitly-named package to the
 * level it should bump by. Walking in dependency order, a package is in the
 * plan when either:
 *   - it is an explicit target — it bumps by its level, or by the level the
 *     cascade needs when that is larger; or
 *   - one of its workspace dependencies is in the plan — the cascade: its
 *     `@skmtc/*` ranges are rewritten to `^<dependency's new version>` and
 *     its own version is bumped as {@link toCascadeStep} says.
 *
 * Mirrors {@link planRelease}, but the explicit-target set drives the direct
 * bumps in place of the registry's published-versions set.
 */
export const planBump = (
  packages: WorkspacePackage[],
  targets: ReadonlyMap<string, BumpLevel>
): Map<string, PlannedRelease> => {
  const plan = new Map<string, PlannedRelease>()

  for (const pkg of toDependencyOrder(packages)) {
    const { imports, level: cascadeLevel } = toCascadeStep(pkg, plan)
    const reasons = [targets.get(pkg.name), cascadeLevel]
    const level = BUMP_LEVELS.findLast(candidate => reasons.includes(candidate))
    if (level) {
      plan.set(pkg.name, { version: incrementVersion(pkg.version, level), imports })
    }
  }

  return plan
}

/** Resolve a CLI token (dir name or full package name) to a workspace package. */
export const resolveTarget = (
  token: string,
  packages: readonly WorkspacePackage[]
): WorkspacePackage => {
  const byName = packages.find(p => p.name === token)
  if (byName) return byName

  const byDir = packages.filter(p => basename(p.dir) === token)
  if (byDir.length === 1) return byDir[0]
  if (byDir.length > 1) {
    throw new Error(`Ambiguous package "${token}": matches ${byDir.map(p => p.name).join(', ')}`)
  }

  const available = packages.map(p => `${basename(p.dir)} (${p.name})`).join(', ')
  throw new Error(`Unknown package "${token}". Available: ${available}`)
}

type BumpArgs = { tokens: string[]; level: BumpLevel; dryRun: boolean }

export const parseBumpArgs = (args: readonly string[]): BumpArgs => {
  const tokens: string[] = []
  let level: BumpLevel = 'patch'
  let dryRun = false

  for (const arg of args) {
    switch (arg) {
      case '--patch':
        level = 'patch'
        break
      case '--minor':
        level = 'minor'
        break
      case '--major':
        level = 'major'
        break
      case '--dry-run':
        dryRun = true
        break
      default:
        if (arg.startsWith('--')) {
          throw new Error(`Unknown flag: ${arg}`)
        }
        tokens.push(arg)
    }
  }

  if (tokens.length === 0) {
    throw new Error('Usage: deno task bump <package...> [--patch|--minor|--major] [--dry-run]')
  }

  return { tokens, level, dryRun }
}

export const bump = async (): Promise<void> => {
  const { tokens, level, dryRun } = parseBumpArgs(Deno.args)
  const rootDir = join(dirname(fromFileUrl(import.meta.url)), '..')
  const packages = await discoverWorkspace(rootDir)

  const targets = new Map<string, BumpLevel>()
  for (const token of tokens) {
    targets.set(resolveTarget(token, packages).name, level)
  }

  const plan = planBump(packages, targets)
  const order = toDependencyOrder(packages).filter(p => plan.has(p.name))

  console.log(`Bump (${level}) + cascade:\n`)
  for (const pkg of order) {
    const planned = plan.get(pkg.name) as PlannedRelease
    const type = targets.has(pkg.name) ? 'named' : 'cascade'
    console.log(`  ${pkg.name}  ${pkg.version} -> ${planned.version}  (${type})`)
  }

  if (dryRun) {
    console.log('\n--dry-run: no files written.')
    return
  }

  await applyPlan(order, plan)
  console.log(
    `\nUpdated ${order.length} package${order.length === 1 ? '' : 's'}. ` +
      `Commit and merge — the Publish workflow releases automatically on merge to main.`
  )
}

if (import.meta.main) {
  try {
    await bump()
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)
    Deno.exit(1)
  }
}
