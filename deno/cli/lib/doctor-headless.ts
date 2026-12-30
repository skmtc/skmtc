/**
 * Headless `doctor` — active diagnostics for the most common
 * agent-affecting failure modes. Walks a fixed checklist and reports
 * each check as `ok | warning | error | skipped` with a hint.
 *
 * Designed so an agent can run `skmtc doctor --json` as the first
 * step when something's off; the structured output points at the
 * specific friction to address (peer-dep skew, two copies of core,
 * malformed manifest, etc.) without having to read stack traces.
 */

import {
  type ConfigDeprecation,
  readConfigDeprecations,
  toConfigLocation,
  toConfigPath
} from '@/lib/project-config.ts'
import { join } from '@std/path/join'
import { isAbsolute } from '@std/path/is-absolute'
import { existsSync } from '@std/fs/exists'
import * as v from 'valibot'
import { manifestContent } from '@skmtc/core/Manifest'
import { toRootPath } from '@/lib/to-root-path.ts'
import {
  ALIAS_FILE_NAMES,
  type AliasSearch,
  findAliasRoot,
  isAliasRoot,
  toAliasUnusableText
} from '@/lib/alias-root.ts'
import { toProjectPath } from '@/lib/to-project-path.ts'
import { Manifest } from '@/lib/manifest.ts'
import { homedir } from 'node:os'
import cliDenoJson from '../deno.json' with { type: 'json' }
import {
  checkAnchorsConfig,
  checkAnchorsCoverage,
  checkAnchorsStaleness
} from '@/lib/doctor-anchors.ts'
import { maskToken, readOperatorAuth, readStoredAuth, toAuthFilePath } from '@/lib/hub-token.ts'
import { Jsr } from '@/lib/jsr.ts'
import type { JsrPkgMetaVersions } from '@/lib/jsr.ts'
import { EnvVariableError } from '@/lib/env.ts'
import { getJsrBaseUrl } from '@/lib/jsr-registry.ts'
import { rootDenoJson } from '@skmtc/core/DenoJson'
import { parseModuleName } from '@skmtc/core/parseModuleName'
import {
  findMissingGenerators,
  type FindMissingGeneratorsFn,
  type MissingGenerator,
  toHighestVersion,
  toRegistryVersions
} from '@/lib/missing-generators.ts'
import { toWorkerModule } from '@/lib/stack-core.ts'
import { greaterThan } from '@std/semver/greater-than'
import { parse as parseSemver } from '@std/semver/parse'
import { canParse as canParseSemver } from '@std/semver/can-parse'
import {
  DEPENDENCY_AGE_FLAG,
  DEPENDENCY_AGE_WINDOW_HOURS,
  enforcesDependencyAgeGate,
  isWithinDependencyAgeWindow,
  supportsDependencyAgeFlag,
  toCliInstallCommand,
  toHoursSincePublish
} from '@/lib/dependency-age.ts'
import {
  checkModuleGraph as checkModuleGraphDefault,
  type CheckModuleGraphFn,
  toCopiesLines,
  toGraphFixHint
} from '@/lib/duplicate-packages.ts'

export type CheckStatus = 'ok' | 'warning' | 'error' | 'skipped'

export type Check = {
  id: string
  status: CheckStatus
  message: string
  hint?: string
  /**
   * Optional structured data for agents that want to act on the
   * check programmatically (e.g. open the file at this path, run
   * this remediation command). Shape varies per check id; agents
   * should branch on `id` before reading.
   */
  data?: Record<string, unknown>
}

export type DoctorResult = {
  skmtcRootPath: string
  globalStateDir: string
  cliVersion: string
  projects: string[]
  checks: Check[]
  /** Each deprecated config name a project still uses, with the command that fixes it. */
  deprecations: ConfigDeprecation[]
  /**
   * Aggregate of `checks.status` — `ok` only when every check is
   * `ok` or `skipped`. Agents can branch on this without re-walking
   * the array.
   */
  summary: CheckStatus
}

type RunDoctorArgs = {
  /**
   * The CLI's own version string — caller passes it in (read from
   * `cli/deno.json`) so this lib has no path coupling to the
   * package manifest.
   */
  cliVersion: string
  /**
   * The running Deno version. Defaults to `Deno.version.deno`;
   * injectable so tests can exercise the version-floor check.
   */
  denoVersion?: string
  /**
   * The registry lookup behind the `cli-version-current` check — the
   * only network call doctor makes. Injectable so tests state the
   * registry's answer instead of reaching for it.
   */
  getLatestCliMeta?: () => Promise<JsrPkgMetaVersions | undefined>
  /**
   * Don't look the registry up at all (`--offline`). Distinct from the
   * lookup failing: doctor's value is naming an accurate cause, so a run
   * that never asked must not report a connectivity problem.
   */
  offline?: boolean
  /**
   * Resolves a project's module graph for the `project-package-copies`
   * check. Injectable so tests state the graph instead of spawning
   * `deno info`.
   */
  checkModuleGraph?: CheckModuleGraphFn
  /**
   * Reads a project's generators for the `project-required-generators`
   * check. Injectable so tests state the answer instead of building them.
   */
  findMissing?: FindMissingGeneratorsFn
}

export const runDoctor = async ({
  cliVersion,
  denoVersion = Deno.version.deno,
  // `scopeName` carries its `@` — `toJsrUrl` joins the parts verbatim.
  getLatestCliMeta = () => Jsr.tryGetLatestMeta({ scopeName: '@skmtc', packageName: 'cli' }),
  offline = false,
  checkModuleGraph = checkModuleGraphDefault,
  findMissing = findMissingGenerators
}: RunDoctorArgs): Promise<DoctorResult> => {
  const skmtcRootPath = toRootPath()
  const globalStateDir = join(homedir(), '.skmtc')
  const projects = listProjects(skmtcRootPath)
  const checks: Check[] = []

  checks.push(await checkCliVersionCurrent({ cliVersion, denoVersion, getLatestCliMeta, offline }))
  checks.push(checkInstallLockfile(denoVersion))
  checks.push(checkDenoVersion(denoVersion))
  checks.push(checkHubAuth())

  const cliCorePin = readCliCorePin()
  const projectCtx: CheckProjectContext = {
    cliCorePin,
    aliasSearch: findAliasRoot({ appRootPath: join(skmtcRootPath, '..') })
  }
  // `deno info` runs once per project; run them side by side.
  const packageCopiesChecks = await Promise.all(
    projects.map(project =>
      checkProjectPackageCopies({ projectName: project, checkModuleGraph, offline })
    )
  )
  // One at a time: with a cold cache, some of many builds at once fail, and
  // their projects would be `skipped`.
  const requiredGeneratorsChecks: Check[] = []
  for (const project of projects) {
    requiredGeneratorsChecks.push(
      await checkProjectRequiredGenerators({ projectName: project, findMissing, offline })
    )
  }
  projects.forEach((project, index) => {
    checks.push(...checkProject(project, projectCtx))
    checks.push(packageCopiesChecks[index])
    checks.push(requiredGeneratorsChecks[index])
  })

  return {
    skmtcRootPath,
    globalStateDir,
    cliVersion,
    projects,
    checks,
    deprecations: projects.flatMap(project => readConfigDeprecations(toProjectPath(project))),
    summary: aggregate(checks)
  }
}

const listProjects = (skmtcRootPath: string): string[] => {
  if (!existsSync(skmtcRootPath)) return []
  try {
    return Array.from(Deno.readDirSync(skmtcRootPath))
      .filter(entry => entry.isDirectory)
      .map(entry => entry.name)
      .sort()
  } catch {
    return []
  }
}

const aggregate = (checks: Check[]): CheckStatus => {
  if (checks.some(c => c.status === 'error')) return 'error'
  if (checks.some(c => c.status === 'warning')) return 'warning'
  return 'ok'
}

/**
 * The registry base URL, or the error a malformed `JSR_URL` raised. Returned
 * rather than thrown so the check can report it instead of escaping.
 */
const readRegistry = (): string | EnvVariableError => {
  try {
    return getJsrBaseUrl()
  } catch (error) {
    if (error instanceof EnvVariableError) return error
    throw error
  }
}

type CheckCliVersionArgs = {
  cliVersion: string
  denoVersion: string
  getLatestCliMeta: () => Promise<JsrPkgMetaVersions | undefined>
  offline: boolean
}

/**
 * Is the running CLI the newest published one? Doctor otherwise reports
 * the version it is running as a fact with nothing to compare it to, so
 * "you are a release behind" stays invisible — and the way you most often
 * end up there is silent: on a Deno that enforces the dependency-age
 * gate, an unpinned `deno install` inside the window resolves the
 * PREVIOUS version and reports success. When that is the situation, say
 * so and name the flag.
 *
 * Diagnostic only: `--offline`, an unreachable registry, a missing
 * publish time or a local build ahead of the registry all degrade to
 * `skipped`/`ok` rather than failing the command. The `--offline` and
 * unreachable cases carry DIFFERENT messages — a run that never asked
 * must not report a connectivity problem.
 */
const checkCliVersionCurrent = async ({
  cliVersion,
  denoVersion,
  getLatestCliMeta,
  offline
}: CheckCliVersionArgs): Promise<Check> => {
  // A malformed JSR_URL is a definite fault, not a connectivity problem: no
  // request is sent, and every command that uses the registry refuses to start.
  const registry = readRegistry()
  if (registry instanceof EnvVariableError) {
    return {
      id: 'cli-version-current',
      status: 'error',
      message: `${registry.message}. Commands that use the registry refuse to start until it is fixed.`
    }
  }

  if (offline) {
    return {
      id: 'cli-version-current',
      status: 'skipped',
      message:
        `Skipped by --offline; the running CLI ${cliVersion} was not compared ` +
        `against ${registry}.`
    }
  }
  // Belt and braces with `tryGetLatestMeta`'s shape check: doctor is the
  // command you run when everything else is broken, so a registry answer
  // it cannot read has to become a `skipped` line, never a throw that
  // takes the other twelve checks down with it.
  //
  // Called through `Promise.resolve().then` rather than `f().catch`: an
  // injected or refactored `getLatestCliMeta` that throws SYNCHRONOUSLY
  // never produces a promise for `.catch` to attach to, so the throw
  // escapes past exactly the guard this comment is describing.
  const meta = await Promise.resolve()
    .then(getLatestCliMeta)
    .catch(() => undefined)
  if (typeof meta?.latest !== 'string' || typeof meta.versions !== 'object') {
    return {
      id: 'cli-version-current',
      status: 'skipped',
      message: `Could not reach ${registry} to compare @skmtc/cli versions.`
    }
  }
  if (meta.latest === cliVersion) {
    return {
      id: 'cli-version-current',
      status: 'ok',
      message: `CLI ${cliVersion} is the latest published @skmtc/cli.`,
      data: { cliVersion, latest: meta.latest }
    }
  }
  if (isAheadOfRegistry(cliVersion, meta.latest)) {
    return {
      id: 'cli-version-current',
      status: 'ok',
      message:
        `CLI ${cliVersion} is ahead of the published ${meta.latest} — ` +
        `a local build, or a release still propagating.`,
      data: { cliVersion, latest: meta.latest }
    }
  }

  const publishedAt = meta.versions?.[meta.latest]?.createdAt
  // Both halves have to hold: the release is young enough to be held
  // back, AND the running Deno is one that enforces the holdback. On
  // Deno < 2.9 nothing is gated, so the explanation would name a cause
  // that does not exist — and the command below correctly omits a flag
  // the prose would be telling the reader to use.
  const heldBack =
    enforcesDependencyAgeGate(denoVersion) && isWithinDependencyAgeWindow(publishedAt)
  const lockPath = join(homedir(), '.deno', 'bin', '.skmtc', 'deno.lock')
  const install = toCliInstallCommand(denoVersion)
  const reinstall = existsSync(lockPath) ? `rm -f ${lockPath} && ${install}` : install

  return {
    id: 'cli-version-current',
    status: 'warning',
    message: `CLI ${cliVersion} is behind the latest published @skmtc/cli ${meta.latest}.`,
    hint: heldBack
      ? `${meta.latest} was published ${formatHours(publishedAt)} ago, inside ` +
        `Deno's ${DEPENDENCY_AGE_WINDOW_HOURS}h minimum-dependency-age window: ` +
        `an install without \`${DEPENDENCY_AGE_FLAG}\` silently resolves an ` +
        `older release instead and reports success. Run: \`${reinstall}\`.`
      : `Run: \`${reinstall}\`.`,
    data: { cliVersion, latest: meta.latest, publishedAt, heldBack }
  }
}

/** Is the running version newer than the registry's latest — a local
 *  build, or a release still propagating? An unparseable version is
 *  treated as not ahead, so the check errs toward reporting a
 *  difference rather than hiding one. */
const isAheadOfRegistry = (cliVersion: string, latest: string): boolean => {
  try {
    return greaterThan(parseSemver(cliVersion), parseSemver(latest))
  } catch {
    return false
  }
}

/** "3 hours" / "45 minutes" — enough to see whether the wait is nearly
 *  over without printing a timestamp the reader has to subtract. */
const formatHours = (publishedAt: string | undefined): string => {
  const hours = toHoursSincePublish(publishedAt)
  if (hours === undefined) return 'an unknown time'
  if (hours < 1) {
    // Negative when the publish time is a touch ahead of the local clock;
    // "a moment" reads correctly either way.
    const minutes = Math.round(hours * 60)
    return minutes <= 1 ? 'a moment' : `${minutes} minutes`
  }
  const rounded = Math.round(hours)
  return rounded === 1 ? '1 hour' : `${rounded} hours`
}

/**
 * Friction #16: the lockfile of the globally-installed `skmtc` CLI,
 * at `~/.deno/bin/.skmtc/deno.lock`, silently pins an old CLI/core
 * version even when `deno install -f` is rerun. We can't fix Deno's
 * behavior from here, but we can detect the situation and tell the
 * operator how to clear it.
 */
const checkInstallLockfile = (denoVersion?: string): Check => {
  const lockPath = join(homedir(), '.deno', 'bin', '.skmtc', 'deno.lock')
  if (!existsSync(lockPath)) {
    return {
      id: 'install-lockfile',
      status: 'skipped',
      message: `No install lockfile at ${lockPath} — not a deno-install setup.`
    }
  }

  try {
    const content = Deno.readTextFileSync(lockPath)
    const coreVersion = toLockedVersion(content, '@skmtc/core')
    const cliVersion = toLockedVersion(content, '@skmtc/cli')

    return {
      id: 'install-lockfile',
      status: 'ok',
      message: `Install lockfile present. Pinned: @skmtc/cli=${cliVersion ?? 'unknown'}, @skmtc/core=${coreVersion ?? 'unknown'}.`,
      // The flag half of this hint only holds where the command actually
      // carries the flag. On a Deno too old to parse it `toCliInstallCommand`
      // omits it, and asserting "not optional" over a command without it
      // is the contradiction the sibling check's two-predicate split exists
      // to avoid.
      hint:
        `If enrichment leaves arrive as \`{}\` inside generators, your installed ` +
        `CLI might be pinned to an old @skmtc/core. Remediation: ` +
        `\`rm -f ${lockPath} && ${toCliInstallCommand(denoVersion)}\`.` +
        (supportsDependencyAgeFlag(denoVersion)
          ? ` The age flag is part of the remediation, not optional: clearing the ` +
            `lock alone re-resolves to the same older version whenever the ` +
            `newest release is under ${DEPENDENCY_AGE_WINDOW_HOURS}h old.`
          : '') +
        ` \`skmtc guide doctor-checks\` describes this check.`,
      data: { lockPath, cliVersion, coreVersion }
    }
  } catch (error) {
    return {
      id: 'install-lockfile',
      status: 'warning',
      message: `Couldn't read install lockfile at ${lockPath}: ${error instanceof Error ? error.message : String(error)}`
    }
  }
}

/**
 * The version a `deno.lock` resolved `packageName` to — the value of its
 * first `"jsr:<name>@<range>": "<version>"` specifier. The key holds the
 * requested range, which Deno normalizes (`^0.29.0` → `0.29`), so only
 * the value names the version that runs.
 */
export const toLockedVersion = (lockContent: string, packageName: string): string | null => {
  const match = lockContent.match(new RegExp(`"jsr:${packageName}@[^"]+":\\s*"([^"]+)"`))
  return match?.[1] ?? null
}

/**
 * Offline shape check of the stored hub credential
 * (`~/.skmtc/auth.json`, written by `skmtc login`). No network call —
 * `skmtc login` is the place that validates the token against the
 * hub. Never includes token material beyond the last 4 characters.
 */
const checkHubAuth = (): Check => {
  const authPath = toAuthFilePath()

  if (!existsSync(authPath)) {
    return {
      id: 'hub-auth',
      status: 'skipped',
      message: `No stored hub credential at ${authPath} — \`skmtc login\` stores one (publish also accepts --token / $SKMTC_HUB_TOKEN).`
    }
  }

  const stored = readStoredAuth()
  // With a clock at 0 no token has expired: the entry itself, valid or not.
  const operatorEntry = readOperatorAuth(() => 0)
  const operator = readOperatorAuth()
  const operatorNote = operator
    ? ` Operator token for ${operator.env} (token ${maskToken(operator.token)}), valid until ${toClockTime(operator.expiresAt)}.`
    : ''

  if (stored === null && operatorEntry === null) {
    return {
      id: 'hub-auth',
      status: 'warning',
      message: `${authPath} exists but is not the expected { env, token } shape.`,
      hint: 'Run `skmtc logout` to delete it, then `skmtc login` to store a fresh token.',
      data: { authPath }
    }
  }

  if (stored === null) {
    return {
      id: 'hub-auth',
      status: 'skipped',
      message: `No everyday login in ${authPath} — \`skmtc login\` stores one.${operatorNote || ' Its operator token has expired.'}`,
      data: { authPath }
    }
  }

  return {
    id: 'hub-auth',
    status: 'ok',
    message: `Stored hub credential for ${stored.env} (token ${maskToken(stored.token)}).${operatorNote}`,
    data: { authPath, env: stored.env }
  }
}

const toClockTime = (epochMs: number): string =>
  new Date(epochMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/**
 * `createBundle` runs `deno bundle -o` — the esbuild-based `deno
 * bundle` re-introduced in Deno 2.4.0. On older Deno the subcommand
 * is absent or rejects `-o`, and the failure surfaces as a generic
 * "Failed to create bundle". Flag a too-old runtime up front.
 */
const checkDenoVersion = (denoVersion: string): Check => {
  const [major = 0, minor = 0] = denoVersion.split('.').map(part => parseInt(part, 10) || 0)
  const satisfiesFloor = major > 2 || (major === 2 && minor >= 4)

  if (satisfiesFloor) {
    return {
      id: 'deno-version',
      status: 'ok',
      message: `Deno ${denoVersion} satisfies the >= 2.4.0 floor for \`deno bundle\`.`,
      data: { denoVersion }
    }
  }

  return {
    id: 'deno-version',
    status: 'warning',
    message: `Deno ${denoVersion} is below 2.4.0 — \`skmtc generate\` builds with the esbuild-based \`deno bundle\` re-introduced in 2.4.0.`,
    hint: `Upgrade Deno with \`deno upgrade\`.`,
    data: { denoVersion }
  }
}

type CheckProjectContext = {
  /**
   * `@skmtc/core` semver constraint declared by the CLI itself (from
   * `cli/deno.json#imports['@skmtc/core']`). Used to flag projects
   * pinning an incompatible core version — friction #7. Passed in
   * from `runDoctor` rather than re-read per check.
   */
  cliCorePin: string | null
  /** What the app's files say about its `@/` alias. */
  aliasSearch: AliasSearch
}

const checkProject = (projectName: string, ctx: CheckProjectContext): Check[] => {
  const projectPath = toProjectPath(projectName)
  const denoJsonPath = join(projectPath, 'deno.json')
  const clientJsonPath = toConfigPath(projectPath)

  const checks: Check[] = []
  checks.push(checkProjectDenoJson(projectName, denoJsonPath))
  checks.push(checkProjectBasePath(projectName, clientJsonPath))
  checks.push(checkProjectAlias(projectName, clientJsonPath, ctx.aliasSearch))
  checks.push(checkProjectConfigNames(projectName, projectPath))
  checks.push(checkProjectCorePin(projectName, denoJsonPath, ctx.cliCorePin))
  checks.push(checkProjectWorkerPin(projectName, denoJsonPath, join(projectPath, 'worker.ts')))
  checks.push(checkProjectManifest(projectName))
  checks.push(checkProjectEnrichments(projectName))
  // Gen-maps (anchors) checks — all three short-circuit to `skipped`
  // when the project hasn't opted in, so they're free for users not
  // using the feature.
  checks.push(checkAnchorsConfig(projectName, projectPath))
  checks.push(checkAnchorsCoverage(projectName, projectPath))
  checks.push(checkAnchorsStaleness(projectName, projectPath))
  return checks
}

/**
 * The deprecated config names a project still uses (`client.json`,
 * `settings.system`), and a `client.json` that `skmtc.config.json` hides.
 */
export const checkProjectConfigNames = (projectName: string, projectPath: string): Check => {
  const id = `config-names/${projectName}`
  const location = toConfigLocation(projectPath)
  const deprecations = readConfigDeprecations(projectPath)
  const names = deprecations
    .filter(deprecation => deprecation.kind !== 'ignoredConfigFile')
    .map(deprecation => `${deprecation.old} (now ${deprecation.new})`)
    .join(', ')

  if (location.ignoredLegacyPath) {
    return {
      id,
      status: 'warning',
      message:
        `Project "${projectName}" has both skmtc.config.json and client.json; client.json is ignored.` +
        (names ? ` It uses deprecated config names: ${names}.` : ''),
      hint: `Delete the one you do not want to keep (${location.ignoredLegacyPath} is ignored). skmtc migrate config does not choose between them.`
    }
  }

  if (deprecations.length === 0) {
    return { id, status: 'ok', message: `Project "${projectName}" uses the current config names.` }
  }

  return {
    id,
    status: 'warning',
    message: `Project "${projectName}" uses deprecated config names: ${names}.`,
    hint: `Run: ${deprecations[0].fix}`
  }
}

const cliImports: Record<string, string | undefined> = cliDenoJson.imports

/**
 * The lower bound of a `jsr:<packageName>@^x.y.z` import (`x.y.z`), or
 * the version of an exact `jsr:<packageName>@x.y.z`. `null` for anything
 * else — another package, a non-`jsr:` specifier, or a range such as
 * `~x.y.z`, `>=x.y.z` or `x.y`.
 */
export const toLowerBound = (importValue: string, packageName: string): string | null => {
  const prefix = `jsr:${packageName}@`
  if (!importValue.startsWith(prefix)) return null
  const version = importValue.slice(prefix.length).replace(/^\^/, '')
  return canParseSemver(version) ? version : null
}

/**
 * The version the CLI's own `cli/deno.json` names for `packageName` —
 * the lower bound of its range — so every pin the CLI writes into a
 * project's `deno.json` is exact.
 *
 * Imported via JSON module syntax so it's resolved at build time. We
 * don't go through `Deno.readTextFileSync(...)` because the path of
 * `cli/deno.json` depends on the install shape (compiled binary vs
 * deno run vs deno-install launcher) — JSON imports work uniformly.
 */
export const readCliLowerBound = (packageName: string): string | null => {
  const value = cliImports[packageName]
  return value === undefined ? null : toLowerBound(value, packageName)
}

/**
 * The CLI's `@skmtc/core` version. Used to flag projects whose pin
 * doesn't match the CLI's; `null` means "skip the comparison". Exported
 * so the pre-flight clone check can reuse it without dragging in the
 * full doctor scaffolding (friction #3: surface a peer-pin mismatch
 * BEFORE downloading).
 */
export const readCliCorePin = (): string | null => readCliLowerBound('@skmtc/core')

/** The CLI's `@skmtc/server` version, which `ensureServerDeps` pins. */
export const readCliServerPin = (): string | null => readCliLowerBound('@skmtc/server')

/**
 * Compares a project's `@skmtc/core` pin to the CLI's own. Friction
 * #7: stale per-project `deno.json` templates pin old core versions
 * that mismatch the bundle's expectations, producing cryptic
 * `No matching export … "SnippetBase"` errors at bundle time.
 *
 * Comparison is intentionally coarse — we surface a warning when the
 * declared major.minor differ, treating patch-level differences as
 * acceptable. Anything more elaborate would require a full semver
 * resolver, which is overkill for a diagnostic check.
 */
const checkProjectCorePin = (
  projectName: string,
  denoJsonPath: string,
  cliCorePin: string | null
): Check => {
  if (cliCorePin === null) {
    return {
      id: `project-core-pin/${projectName}`,
      status: 'skipped',
      message: `Could not read the CLI's own @skmtc/core pin; comparison skipped.`
    }
  }
  if (!existsSync(denoJsonPath)) {
    return {
      id: `project-core-pin/${projectName}`,
      status: 'skipped',
      message: `Project "${projectName}" has no deno.json; core-pin check skipped.`
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(Deno.readTextFileSync(denoJsonPath))
  } catch {
    return {
      id: `project-core-pin/${projectName}`,
      status: 'skipped',
      message: `Project "${projectName}" deno.json unparseable; core-pin check skipped.`
    }
  }
  const projectCoreValueRaw =
    parsed && typeof parsed === 'object' && 'imports' in parsed
      ? (parsed as { imports?: Record<string, unknown> }).imports?.['@skmtc/core']
      : undefined
  if (typeof projectCoreValueRaw !== 'string') {
    return {
      id: `project-core-pin/${projectName}`,
      status: 'warning',
      message: `Project "${projectName}" doesn't pin @skmtc/core in its deno.json.`,
      hint:
        `Add "@skmtc/core": "jsr:@skmtc/core@${cliCorePin}" under "imports". ` +
        `Without a pin, \`deno bundle\` resolves arbitrarily and you may hit ` +
        `peer-version skew (cryptic "No matching export" errors).`
    }
  }
  const projectMatch = projectCoreValueRaw.match(/^jsr:@skmtc\/core@(.+)$/)
  if (!projectMatch) {
    return {
      id: `project-core-pin/${projectName}`,
      status: 'warning',
      message: `Project "${projectName}" pins @skmtc/core via a non-JSR specifier: ${projectCoreValueRaw}.`,
      hint:
        `Doctor's heuristic only understands jsr: specifiers. If you intend ` +
        `a local override, that's fine — doctor just can't compare it.`
    }
  }
  const projectPin = projectMatch[1]
  // The generator stack decides the core (#333). A core that ships the
  // worker entry runs whatever version the stack pins, so a CLI on another
  // core is fine; only an older stack still needs the CLI's core.
  if (toWorkerModule({ '@skmtc/core': projectCoreValueRaw }) === '@skmtc/core/worker') {
    return {
      id: `project-core-pin/${projectName}`,
      status: 'ok',
      message: `Project "${projectName}" runs @skmtc/core ${projectPin}, the core its generators pin.`
    }
  }
  const cliMajorMinor = toMajorMinor(cliCorePin)
  const projectMajorMinor = toMajorMinor(projectPin)
  if (cliMajorMinor === null || projectMajorMinor === null) {
    return {
      id: `project-core-pin/${projectName}`,
      status: 'warning',
      message: `Couldn't parse one or both @skmtc/core pins (cli: ${cliCorePin}, project: ${projectPin}); manual review required.`
    }
  }
  if (cliMajorMinor !== projectMajorMinor) {
    return {
      id: `project-core-pin/${projectName}`,
      status: 'warning',
      message: `Project "${projectName}" pins @skmtc/core ${projectPin}; the CLI uses ${cliCorePin}. Major.minor mismatch.`,
      hint:
        `Update the project's "@skmtc/core" pin to "jsr:@skmtc/core@${cliCorePin}" to match. ` +
        `Stale pins are the root cause of "No matching export … SnippetBase" errors at bundle time. ` +
        `\`skmtc guide doctor-checks\` describes this check.`,
      data: { projectPin, cliCorePin }
    }
  }
  return {
    id: `project-core-pin/${projectName}`,
    status: 'ok',
    message: `Project "${projectName}" pins @skmtc/core ${projectPin}; CLI uses ${cliCorePin} (compatible).`
  }
}

/** Bound on `deno info` — a cold cache with no network would otherwise hang doctor. */
const MODULE_GRAPH_TIMEOUT_MS = 20_000

type CheckProjectPackageCopiesArgs = {
  projectName: string
  checkModuleGraph: CheckModuleGraphFn
  offline: boolean
}

/**
 * The project pin alone doesn't decide which `@skmtc/core` runs: the
 * worker, the installed generators and `lang-*` each resolve their own.
 * Two copies make generation write empty files and report success.
 *
 * Reads the module graph (`deno info --frozen` on `worker.ts`, so the
 * lockfile is never written), which names the packages that import each
 * copy — the graph every `generate` builds its bundle from. `--offline`
 * skips it.
 */
const checkProjectPackageCopies = async ({
  projectName,
  checkModuleGraph,
  offline
}: CheckProjectPackageCopiesArgs): Promise<Check> => {
  const id = `project-package-copies/${projectName}`
  const projectPath = toProjectPath(projectName)

  if (readServerUrl(projectPath) !== undefined) {
    return {
      id,
      status: 'skipped',
      message: `Project "${projectName}" generates on its stack server (skmtc.config.json#serverUrl); no local bundle runs.`
    }
  }

  if (offline) {
    return {
      id,
      status: 'skipped',
      message: `Skipped by --offline; the module graph of project "${projectName}" was not read.`
    }
  }

  const graphCheck = await checkModuleGraph(projectPath, {
    frozen: true,
    timeoutMs: MODULE_GRAPH_TIMEOUT_MS
  })

  switch (graphCheck.type) {
    case 'duplicates':
      return {
        id,
        status: 'error',
        message: `Project "${projectName}" resolves more than one copy of a package:\n${toCopiesLines(graphCheck.duplicates)}`,
        hint: `Generation against this graph writes empty files and reports success. ${toGraphFixHint({ projectName, projectPath })}`,
        data: { source: 'module-graph', duplicates: graphCheck.duplicates }
      }
    case 'single-copies':
      return {
        id,
        status: 'ok',
        message: `Project "${projectName}" resolves one copy of each package:\n${toCopiesLines(graphCheck.packages)}`,
        data: { source: 'module-graph', packages: graphCheck.packages }
      }
    case 'unavailable':
      return {
        id,
        status: 'skipped',
        message: `Could not tell which @skmtc/core project "${projectName}" uses: ${graphCheck.reason}`
      }
  }
}

type CheckProjectRequiredGeneratorsArgs = {
  projectName: string
  findMissing: FindMissingGeneratorsFn
  offline: boolean
}

/**
 * Core fails a run when an entry declares a projection of a generator that
 * is not in the stack. It reads the entries from a build outside the
 * project, with a copy of `deno.lock`, so it writes nothing to the project.
 * `--offline` skips it, because the build can need the network.
 */
const checkProjectRequiredGenerators = async ({
  projectName,
  findMissing,
  offline
}: CheckProjectRequiredGeneratorsArgs): Promise<Check> => {
  const id = `project-required-generators/${projectName}`
  const projectPath = toProjectPath(projectName)

  if (readServerUrl(projectPath) !== undefined) {
    return {
      id,
      status: 'skipped',
      message: `Project "${projectName}" generates on its stack server (skmtc.config.json#serverUrl); its local generators do not run.`
    }
  }

  if (offline) {
    return {
      id,
      status: 'skipped',
      message: `Skipped by --offline; the generators of project "${projectName}" were not read.`
    }
  }

  try {
    const configPath = join(projectPath, 'deno.json')
    const contents = v.parse(rootDenoJson, JSON.parse(await Deno.readTextFile(configPath)))
    const missing = await findMissing({
      projectPath,
      configPath,
      contents,
      timeoutMs: MODULE_GRAPH_TIMEOUT_MS
    })

    if (missing.length === 0) {
      return {
        id,
        status: 'ok',
        message: `Project "${projectName}" has every generator that its generators need.`
      }
    }

    const lines = missing.map(
      ({ generatorId, neededBy }) =>
        `  ${generatorId} ← ${neededBy.map(({ generatorId }) => generatorId).join(', ')}`
    )
    return {
      id,
      status: 'error',
      message: `Project "${projectName}" does not have every generator that its generators need:\n${lines.join('\n')}`,
      hint: toRequiredGeneratorsHint({ projectName, imports: contents.imports, missing }),
      data: { missing }
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return {
      id,
      status: 'skipped',
      message: `Could not tell which generators project "${projectName}" needs. ${reason}`
    }
  }
}

type ToRequiredGeneratorsHintArgs = {
  projectName: string
  imports: Record<string, string> | undefined
  missing: MissingGenerator[]
}

/**
 * Installing a published generator again, at its version, also adds what it
 * needs. A local generator cannot be installed, so when only local ones
 * need a generator, the fix is to install that generator and to skip it.
 */
const toRequiredGeneratorsHint = ({
  projectName,
  imports = {},
  missing
}: ToRequiredGeneratorsHintArgs): string => {
  const needs = missing.map(({ generatorId, neededBy }) => ({
    generatorId,
    neededBy,
    published: neededBy.filter(needing => imports[needing.generatorId]?.startsWith('jsr:'))
  }))
  const published = needs
    .flatMap(({ published }) => published)
    .map(({ generatorId, version }) => toInstallSpecifier(generatorId, imports, version))
  const local = needs
    .filter(({ published }) => published.length === 0)
    .map(({ generatorId, neededBy }) => {
      const version = toHighestVersion(toRegistryVersions(neededBy))
      return { generatorId, specifier: toVersionSpecifier(generatorId, version) }
    })

  return [
    ...(published.length === 0
      ? []
      : [
          `Run \`skmtc install ${Array.from(new Set(published)).join(' ')} ${projectName}\`, ` +
            'which adds each missing generator and puts it in settings.skip.'
        ]),
    ...(local.length === 0
      ? []
      : [
          `Run \`skmtc install ${local.map(({ specifier }) => specifier).join(' ')} ${projectName}\`. ` +
            `Then add ${local.map(({ generatorId }) => `"${generatorId}"`).join(', ')} to settings.skip ` +
            `in ${toConfigPath(toProjectPath(projectName))}.`
        ])
  ].join(' ')
}

const toVersionSpecifier = (generatorId: string, version: string | undefined): string =>
  version === undefined ? generatorId : `${generatorId}@${version}`

const toInstallSpecifier = (
  generatorId: string,
  imports: Record<string, string>,
  resolvedVersion: string | undefined
): string => {
  const { version } = parseModuleName(imports[generatorId] ?? '')
  // A shell can change a range (cmd.exe removes `^`), so for a range this
  // names the version that it resolves to.
  return toVersionSpecifier(
    generatorId,
    version !== null && canParseSemver(version) ? version : resolvedVersion
  )
}

const readServerUrl = (projectPath: string): string | undefined => {
  try {
    const parsed: unknown = JSON.parse(Deno.readTextFileSync(toConfigPath(projectPath)))
    return parsed &&
      typeof parsed === 'object' &&
      'serverUrl' in parsed &&
      typeof parsed.serverUrl === 'string'
      ? parsed.serverUrl
      : undefined
  } catch {
    return undefined
  }
}

/**
 * Extracts `major.minor` from a semver constraint like `^0.3.0` or
 * `~1.2.3` or `0.3`. Returns `null` for `*`, `latest`, anything we
 * can't parse — doctor degrades to "manual review" rather than
 * guessing.
 *
 * Exported alongside {@link readCliCorePin} so the pre-flight clone
 * check can use the same major.minor comparison heuristic doctor
 * uses (don't reinvent semver matching for two call sites).
 */
export const toMajorMinor = (constraint: string): string | null => {
  const match = constraint.match(/(\d+)\.(\d+)/)
  if (!match) return null
  return `${match[1]}.${match[2]}`
}

const checkProjectDenoJson = (projectName: string, denoJsonPath: string): Check => {
  if (!existsSync(denoJsonPath)) {
    return {
      id: `project-deno-json/${projectName}`,
      status: 'error',
      message: `Project "${projectName}" is missing ${denoJsonPath}.`,
      hint: 'Run `skmtc init` to scaffold the project state, or delete the directory if it was abandoned.'
    }
  }
  try {
    JSON.parse(Deno.readTextFileSync(denoJsonPath))
    return {
      id: `project-deno-json/${projectName}`,
      status: 'ok',
      message: `Project "${projectName}" has a parseable deno.json.`
    }
  } catch (error) {
    return {
      id: `project-deno-json/${projectName}`,
      status: 'error',
      message: `Project "${projectName}" deno.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}.`,
      hint: `Open ${denoJsonPath} and fix the syntax error, then re-run.`
    }
  }
}

const outputSettings = v.object({
  settings: v.object({
    basePath: v.string(),
    packages: v.optional(v.array(v.unknown())),
    imports: v.optional(v.object({ style: v.optional(v.string()) }))
  })
})

type OutputSettings = {
  basePath: string | undefined
  hasPackages: boolean
  /** Whether `settings.imports.style` is `relative`, so no generated import uses `@/`. */
  hasRelativeImports: boolean
}

const noOutputSettings: OutputSettings = {
  basePath: undefined,
  hasPackages: false,
  hasRelativeImports: false
}

/** `settings.basePath`, whether `settings.packages` has entries, and the import style. Nothing for a file that does not read. */
const readOutputSettings = (clientJsonPath: string): OutputSettings => {
  try {
    const parsed = v.safeParse(outputSettings, JSON.parse(Deno.readTextFileSync(clientJsonPath)))

    return parsed.success
      ? {
          basePath: parsed.output.settings.basePath,
          hasPackages: (parsed.output.settings.packages ?? []).length > 0,
          hasRelativeImports: parsed.output.settings.imports?.style === 'relative'
        }
      : noOutputSettings
  } catch {
    return noOutputSettings
  }
}

/**
 * Generated files import each other through `@/`, so those imports resolve
 * only when `basePath` is the folder that alias points to. A mismatch
 * generates with no error, and the app then fails to resolve the imports.
 *
 * `skipped` whenever the CLI cannot tell: `project-base-path` already
 * reports a missing or unreadable `basePath`, a project with `packages`
 * has one `@/` for each package, an alias that only a bundler config
 * states is not readable from here, an alias to a folder outside the root
 * is one no `basePath` can be, and an extended config that cannot be read
 * may move the alias.
 */
const checkProjectAlias = (
  projectName: string,
  clientJsonPath: string,
  aliasSearch: AliasSearch
): Check => {
  const id = `project-alias/${projectName}`
  const { basePath, hasPackages, hasRelativeImports } = readOutputSettings(clientJsonPath)

  if (basePath === undefined) {
    return {
      id,
      status: 'skipped',
      message: `Project "${projectName}" has no basePath to compare.`
    }
  }

  if (hasPackages) {
    return {
      id,
      status: 'skipped',
      message: `Project "${projectName}" sets settings.packages, so each package root has its own "@/".`
    }
  }

  if (hasRelativeImports) {
    return {
      id,
      status: 'skipped',
      message: `Project "${projectName}" sets settings.imports.style to "relative", so no generated import uses "@/".`
    }
  }

  const unusable = toAliasUnusableText(aliasSearch)

  if (unusable !== undefined) {
    return { id, status: 'skipped', message: unusable }
  }

  if (aliasSearch.type !== 'found') {
    return {
      id,
      status: 'skipped',
      message: `No "@/" alias found in ${ALIAS_FILE_NAMES.join(', ')}; an alias in a bundler config is not read.`
    }
  }

  const { aliasRoot } = aliasSearch

  if (isAliasRoot(basePath, aliasRoot)) {
    return {
      id,
      status: 'ok',
      message: `Project "${projectName}" basePath "${basePath}" is the folder "@/" points to (${aliasRoot.from}).`,
      data: { basePath, aliasRoot }
    }
  }

  return {
    id,
    status: 'warning',
    message: `Project "${projectName}" basePath is "${basePath}", and "@/" points to "${aliasRoot.path}" (${aliasRoot.from}).`,
    hint:
      'Generated files import each other through "@/", so those imports resolve only when ' +
      `the two are one folder. Set \`settings.basePath\` to "${aliasRoot.path}" and run ` +
      `\`skmtc generate ${projectName}\`, or point "@/" at "${basePath}". ` +
      '`skmtc guide model` gives the convention.',
    data: { basePath, aliasRoot }
  }
}

const checkProjectBasePath = (projectName: string, clientJsonPath: string): Check => {
  if (!existsSync(clientJsonPath)) {
    return {
      id: `project-base-path/${projectName}`,
      status: 'warning',
      message: `Project "${projectName}" has no skmtc.config.json — generate runs will need an explicit [schema] arg.`,
      hint: `Run \`skmtc init ${projectName} <basePath>\` to scaffold it.`
    }
  }
  try {
    const parsed = JSON.parse(Deno.readTextFileSync(clientJsonPath))
    const basePath: unknown = parsed?.settings?.basePath
    if (typeof basePath !== 'string') {
      return {
        id: `project-base-path/${projectName}`,
        status: 'warning',
        message: `Project "${projectName}" has skmtc.config.json but no settings.basePath.`,
        hint: 'Set `settings.basePath` so generated files land in a known location. `skmtc guide model` gives the convention.'
      }
    }
    if (isAbsolute(basePath)) {
      // Friction #13 — absolute paths get concatenated onto the
      // SKMTC root. We can't auto-fix at runtime but we can flag it.
      return {
        id: `project-base-path/${projectName}`,
        status: 'error',
        message: `Project "${projectName}" has an absolute basePath: ${basePath}.`,
        hint: 'basePath must be relative to the SKMTC root. Edit skmtc.config.json or re-run `skmtc init` with a relative path.'
      }
    }
    return {
      id: `project-base-path/${projectName}`,
      status: 'ok',
      message: `Project "${projectName}" basePath is "${basePath}".`,
      data: { basePath }
    }
  } catch (error) {
    return {
      id: `project-base-path/${projectName}`,
      status: 'error',
      message: `Project "${projectName}" skmtc.config.json is unreadable: ${error instanceof Error ? error.message : String(error)}.`
    }
  }
}

/**
 * `clone` once produced a project whose deno.json had only the
 * `@scope/gen-*` local mappings — the CLI-generated `worker.ts` does
 * `import toWorker from '@skmtc/worker'`, so without that pin
 * `deno bundle` fails with an unresolved-import error. `bundle` now
 * writes the pin via `ensureWorkerDeps`; this check surfaces a project
 * that predates that fix or had the pin removed. A project with no
 * `worker.ts` yet is ok-noop: the first build (`skmtc generate` for a
 * local project, or `skmtc bundle`) writes both the worker and the pin.
 */
const checkProjectWorkerPin = (
  projectName: string,
  denoJsonPath: string,
  workerPath: string
): Check => {
  if (!existsSync(denoJsonPath)) {
    return {
      id: `project-worker-pin/${projectName}`,
      status: 'skipped',
      message: `Project "${projectName}" has no deno.json — worker-pin check skipped.`
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(Deno.readTextFileSync(denoJsonPath))
  } catch {
    return {
      id: `project-worker-pin/${projectName}`,
      status: 'skipped',
      message: `Project "${projectName}" deno.json is unparseable — worker-pin check skipped.`
    }
  }
  const imports = (parsed as { imports?: Record<string, unknown> })?.imports ?? {}

  if (!existsSync(workerPath)) {
    return {
      id: `project-worker-pin/${projectName}`,
      status: 'ok',
      message: `Project "${projectName}" has no worker.ts yet; the first build (\`skmtc generate\` or \`skmtc bundle\`) writes it along with the @skmtc/worker pin.`
    }
  }

  const stringImports = Object.fromEntries(
    Object.entries(imports).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value]] : []
    )
  )
  if (toWorkerModule(stringImports) === '@skmtc/core/worker') {
    return {
      id: `project-worker-pin/${projectName}`,
      status: 'ok',
      message: `Project "${projectName}" takes its worker entry from @skmtc/core/worker; no @skmtc/worker pin needed.`
    }
  }

  if (imports['@skmtc/worker'] === undefined) {
    return {
      id: `project-worker-pin/${projectName}`,
      status: 'warning',
      message: `Project "${projectName}" has no @skmtc/worker pin — the generated worker.ts will not bundle.`,
      hint: `Run \`skmtc bundle ${projectName}\` — it writes the pin automatically — or add "@skmtc/worker" to the project's deno.json imports.`
    }
  }

  return {
    id: `project-worker-pin/${projectName}`,
    status: 'ok',
    message: `Project "${projectName}" pins @skmtc/worker.`
  }
}

const checkProjectManifest = (projectName: string): Check => {
  const manifestPath = Manifest.toPath(projectName)
  if (!existsSync(manifestPath)) {
    return {
      id: `project-manifest/${projectName}`,
      status: 'skipped',
      message: `Project "${projectName}" has no manifest yet — run \`skmtc generate ${projectName}\` to produce one.`
    }
  }
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(Deno.readTextFileSync(manifestPath))
  } catch (error) {
    return {
      id: `project-manifest/${projectName}`,
      status: 'warning',
      message: `Project "${projectName}" manifest.json is not valid JSON (${error instanceof Error ? error.message : String(error)}).`,
      hint:
        'Re-run `skmtc generate` to rewrite it. Stale/malformed manifests are tolerated at runtime ' +
        'but cleanup of previous artifacts will be skipped on this run.'
    }
  }
  const validated = v.safeParse(manifestContent, parsedJson)
  if (!validated.success) {
    // Friction #26: stale-schema manifest. At runtime the tolerant
    // reader degrades to null + warning, which is non-fatal — so
    // this is a `warning` not an `error` from doctor's perspective.
    const summary = validated.issues[0]?.message ?? 'schema mismatch'
    return {
      id: `project-manifest/${projectName}`,
      status: 'warning',
      message: `Project "${projectName}" manifest.json doesn't match the current @skmtc/core schema (${summary}).`,
      hint: 'Re-run `skmtc generate` to rewrite the manifest in the current shape.'
    }
  }
  return {
    id: `project-manifest/${projectName}`,
    status: 'ok',
    message: `Project "${projectName}" manifest.json is current.`
  }
}

/**
 * Static enrichment-address check against the last manifest. The
 * generate-phase consumption audit (core 0.28.0+) records enrichment
 * config the engine never consumed — typo'd generator ids, paths,
 * methods, model names, schema-dropped keys — on
 * `manifest.enrichmentWarnings`. Doctor surfaces those verdicts without
 * re-running, so dead enrichment config is visible between runs.
 *
 * Only `warning`-level entries fail the check; `info` entries
 * (enrichments on deliberately skipped items) are a routine state and
 * keep the check `ok`. Manifest read problems are `skipped`, not
 * re-reported — `project-manifest` owns those.
 */
const checkProjectEnrichments = (projectName: string): Check => {
  const id = `project-enrichments/${projectName}`
  const manifestPath = Manifest.toPath(projectName)

  if (!existsSync(manifestPath)) {
    return {
      id,
      status: 'skipped',
      message: `Project "${projectName}" has no manifest yet — enrichment check skipped.`
    }
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(Deno.readTextFileSync(manifestPath))
  } catch {
    return {
      id,
      status: 'skipped',
      message: `Project "${projectName}" manifest.json is unreadable — enrichment check skipped (see project-manifest).`
    }
  }

  const validated = v.safeParse(manifestContent, parsedJson)
  if (!validated.success) {
    return {
      id,
      status: 'skipped',
      message: `Project "${projectName}" manifest.json doesn't match the current schema — enrichment check skipped (see project-manifest).`
    }
  }

  const warnings = validated.output.enrichmentWarnings

  if (warnings === undefined) {
    return {
      id,
      status: 'skipped',
      message:
        `Project "${projectName}" manifest predates enrichment warnings — ` +
        `re-run \`skmtc generate ${projectName}\` with @skmtc/core 0.28+ to enable this check.`
    }
  }

  const actionable = warnings.filter(warning => warning.level === 'warning')
  const infoCount = warnings.length - actionable.length

  if (actionable.length > 0) {
    const preview = actionable
      .slice(0, 3)
      .map(warning => warning.message)
      .join('; ')
    const ellipsis = actionable.length > 3 ? '; …' : ''
    return {
      id,
      status: 'warning',
      message:
        `Project "${projectName}" last generate reported ${actionable.length} ` +
        `enrichment warning(s): ${preview}${ellipsis}`,
      hint:
        'Fix the flagged keys in `.settings/skmtc.config.json#settings.enrichments`, then re-run ' +
        '`skmtc generate`. Full list: `manifest.enrichmentWarnings` (warnings are also printed ' +
        'by `skmtc generate`).',
      data: { enrichmentWarnings: warnings }
    }
  }

  return {
    id,
    status: 'ok',
    message:
      infoCount > 0
        ? `Project "${projectName}" enrichments are clean (${infoCount} info note(s) about skipped items).`
        : `Project "${projectName}" enrichments were all consumed on the last generate.`
  }
}
