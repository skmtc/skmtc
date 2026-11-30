/**
 * Doctor-headless lives in a strange spot for testing: it reads real
 * paths via `toRootPath()` (walks up `cwd` for `.skmtc/`) and the
 * user's home dir (`~/.deno/bin/.skmtc/deno.lock`). To keep tests
 * hermetic we drop into a fresh `Deno.makeTempDir`, build a fake
 * `.skmtc/<project>/` structure, and let `runDoctor` walk the real
 * filesystem against it.
 *
 * `printDoctorResult` is tested separately and doesn't need fs setup.
 */

import { assertEquals } from '@std/assert/equals'
import { assertStringIncludes } from '@std/assert/string-includes'
import { join } from '@std/path/join'
import { ensureDir } from '@std/fs/ensure-dir'
import {
  runDoctor as runDoctorWithRegistry,
  toLockedVersion,
  toLowerBound,
  type Check
} from '@/lib/doctor-headless.ts'
import { printDoctorResult } from '@/commands/doctor.ts'
import { captureStdout } from '@/tests/strict-mode-helpers.test.ts'
import { withEnv } from '@/tests/mocks/env.mock.ts'
import { assertRejects } from '@std/assert/rejects'
import { assertMatch } from '@std/assert/match'
import { existsSync } from '@std/fs/exists'
import { bundleHeadless } from '@/lib/bundle-headless.ts'
import { installHeadless } from '@/lib/install-headless.ts'
import { findMissingGenerators } from '@/lib/missing-generators.ts'
import {
  toProjectSnapshot,
  toStackRegistry,
  withStackProject,
  workspaceMemberFiles
} from '@/tests/mocks/stack-registry.mock.ts'
import { checkModuleGraph, type PackageCopiesCheck } from '@/lib/duplicate-packages.ts'
import { Manager } from '@/lib/manager.ts'
import { SkmtcRoot } from '@/lib/skmtc-root.ts'
import {
  twoCoreRegistry,
  withJsrRegistryServer,
  withRegistryProject
} from '@/tests/mocks/jsr-registry-server.mock.ts'

/**
 * `runDoctor` with the registry lookup answered as "unreachable" — the
 * checks below are filesystem facts, and a real fetch would make every
 * one of them depend on the network. The registry comparison has its own
 * tests, which state the registry's answer explicitly.
 */
const runDoctor = (
  args: Parameters<typeof runDoctorWithRegistry>[0]
): ReturnType<typeof runDoctorWithRegistry> =>
  runDoctorWithRegistry({
    getLatestCliMeta: () => Promise.resolve(undefined),
    checkModuleGraph: () =>
      Promise.resolve({ type: 'unavailable', reason: 'not resolved in tests' }),
    findMissing: () => Promise.resolve([]),
    ...args
  })

/**
 * Sets up a temp directory, cd's into it, runs `fn` with the temp dir
 * path, and restores cwd. `toRootPath()` walks up `cwd` looking for
 * `.skmtc/`, so cd'ing into the temp dir is what makes doctor read
 * our fixture instead of the real workspace.
 *
 * `toRootPath` also walks up to `homedir()`, so we need the temp dir
 * to be inside the user's home — `Deno.makeTempDir` defaults to
 * `$TMPDIR` which on macOS is *outside* `$HOME`. We work around that
 * by passing `{ dir: homedir() }` to `makeTempDir`.
 */
const withTempSkmtcRoot = async (fn: (tempRoot: string) => Promise<void>): Promise<void> => {
  const { homedir } = await import('node:os')
  const tempRoot = await Deno.makeTempDir({ dir: homedir(), prefix: 'doctor-test-' })
  await ensureDir(join(tempRoot, '.skmtc'))
  const originalCwd = Deno.cwd()
  Deno.chdir(tempRoot)
  try {
    await fn(tempRoot)
  } finally {
    Deno.chdir(originalCwd)
    await Deno.remove(tempRoot, { recursive: true })
  }
}

Deno.test('runDoctor - empty SKMTC root reports zero projects and OK summary', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const result = await runDoctor({ cliVersion: '0.1.5' })
    assertEquals(result.projects, [])
    assertEquals(result.skmtcRootPath, join(tempRoot, '.skmtc'))
    assertEquals(result.cliVersion, '0.1.5')
    // Only the global checks (install-lockfile, deno-version) ran —
    // neither can be `error` here (the test runs against the real
    // homedir, so install-lockfile is `ok` or `skipped`).
    assertEquals(result.summary === 'error', false)
  })
})

Deno.test('runDoctor - flags an absolute basePath as error (friction #13)', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'bad-base-path')
    await ensureDir(join(projectPath, '.settings'))
    await Deno.writeTextFile(join(projectPath, 'deno.json'), JSON.stringify({ imports: {} }))
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'client.json'),
      JSON.stringify({ settings: { basePath: '/absolute/path' } })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    assertEquals(result.summary, 'error')
    const basePathCheck = result.checks.find(c => c.id === 'project-base-path/bad-base-path')
    assertEquals(basePathCheck?.status, 'error')
    assertStringIncludes(basePathCheck?.message ?? '', 'absolute basePath')
  })
})

type AliasProject = {
  settings: Record<string, unknown>
  /** Files of the app root, such as `tsconfig.json`. */
  appFiles?: Record<string, string>
}

/** The `project-alias` check of one project, in a root with these app files. */
const runAliasCheck = async ({ settings, appFiles = {} }: AliasProject) => {
  const found: (Awaited<ReturnType<typeof runDoctor>>['checks'][number] | undefined)[] = []

  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'my-api')
    await ensureDir(join(projectPath, '.settings'))
    await Deno.writeTextFile(join(projectPath, 'deno.json'), JSON.stringify({ imports: {} }))
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'skmtc.config.json'),
      JSON.stringify({ settings })
    )
    for (const [name, text] of Object.entries(appFiles)) {
      await Deno.writeTextFile(join(tempRoot, name), text)
    }

    const result = await runDoctor({ cliVersion: '0.1.5', offline: true })
    found.push(result.checks.find(check => check.id === 'project-alias/my-api'))
  })

  return found[0]
}

const SRC_ALIAS = JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } })

Deno.test('runDoctor - project-alias is ok when basePath is the folder "@/" points to', async () => {
  const check = await runAliasCheck({
    settings: { basePath: './src' },
    appFiles: { 'tsconfig.json': SRC_ALIAS }
  })

  assertEquals(check?.status, 'ok')
})

// The trap: this project generates with no error, and its files then import
// `@/types/…` from a folder the app resolves somewhere else.
Deno.test('runDoctor - project-alias warns when basePath is another folder', async () => {
  const check = await runAliasCheck({
    settings: { basePath: 'src/generated' },
    appFiles: { 'tsconfig.json': SRC_ALIAS }
  })

  assertEquals(check?.status, 'warning')
  assertStringIncludes(check?.message ?? '', '"@/" points to "src" (tsconfig.json)')
  assertStringIncludes(check?.hint ?? '', 'Set `settings.basePath` to "src"')
})

Deno.test('runDoctor - project-alias is skipped when it cannot tell', async () => {
  const noAlias = await runAliasCheck({ settings: { basePath: 'src' } })
  const packages = await runAliasCheck({
    settings: { basePath: '.', packages: [{ rootPath: 'packages/sdk/src' }] },
    appFiles: { 'tsconfig.json': SRC_ALIAS }
  })

  assertEquals(noAlias?.status, 'skipped')
  assertStringIncludes(noAlias?.message ?? '', 'No "@/" alias found in tsconfig.json')
  assertEquals(packages?.status, 'skipped')
  assertStringIncludes(packages?.message ?? '', 'settings.packages')
})

// The trap: an alias outside the root, or one behind a config that cannot
// be read, is not "no alias". Each says what it found.
Deno.test('runDoctor - project-alias says why an alias it found cannot be compared', async () => {
  const outside = await runAliasCheck({
    settings: { basePath: 'src' },
    appFiles: {
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['../shared/src/*'] } } })
    }
  })
  const unreadable = await runAliasCheck({
    settings: { basePath: 'src' },
    appFiles: {
      'tsconfig.json': JSON.stringify({
        extends: '@acme/tsconfig',
        compilerOptions: { paths: { '@/*': ['./src/*'] } }
      })
    }
  })

  assertEquals(outside?.status, 'skipped')
  assertStringIncludes(outside?.message ?? '', '"@/" points to "../shared/src" (tsconfig.json), a folder outside')
  assertEquals(unreadable?.status, 'skipped')
  assertStringIncludes(unreadable?.message ?? '', 'extends "@acme/tsconfig", and skmtc could not read that config')
})

Deno.test('runDoctor - warns on stale-schema manifest (friction #26)', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'stale-manifest')
    await ensureDir(join(projectPath, '.settings'))
    await Deno.writeTextFile(join(projectPath, 'deno.json'), JSON.stringify({ imports: {} }))
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'client.json'),
      JSON.stringify({ settings: { basePath: './src' } })
    )
    // Stale-schema manifest: missing parseIssues
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'manifest.json'),
      JSON.stringify({
        deploymentId: 'stale',
        traceId: 'stale',
        spanId: 'stale',
        files: {},
        previews: {},
        results: {},
        startAt: 0,
        endAt: 0
      })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const manifestCheck = result.checks.find(c => c.id === 'project-manifest/stale-manifest')
    assertEquals(manifestCheck?.status, 'warning')
    assertStringIncludes(manifestCheck?.message ?? '', "doesn't match the current")

    // The enrichment check must not double-report a broken manifest —
    // it defers to project-manifest and skips.
    const enrichmentCheck = result.checks.find(c => c.id === 'project-enrichments/stale-manifest')
    assertEquals(enrichmentCheck?.status, 'skipped')
  })
})

/**
 * A minimal manifest that passes the current `manifestContent` schema.
 * `enrichmentWarnings` is spread in per test — absent models a manifest
 * written by a pre-0.28 core.
 */
const validManifest = (extra: Record<string, unknown> = {}): string =>
  JSON.stringify({
    deploymentId: 'run-1',
    traceId: 'trace-1',
    spanId: 'span-1',
    files: {},
    previews: {},
    results: {},
    parseIssues: [],
    startAt: 0,
    endAt: 0,
    ...extra
  })

const writeProjectWithManifest = async (
  tempRoot: string,
  projectName: string,
  manifestJson: string
): Promise<void> => {
  const projectPath = join(tempRoot, '.skmtc', projectName)
  await ensureDir(join(projectPath, '.settings'))
  await Deno.writeTextFile(join(projectPath, 'deno.json'), JSON.stringify({ imports: {} }))
  await Deno.writeTextFile(
    join(projectPath, '.settings', 'client.json'),
    JSON.stringify({ settings: { basePath: './src' } })
  )
  await Deno.writeTextFile(join(projectPath, '.settings', 'manifest.json'), manifestJson)
}

Deno.test('runDoctor - surfaces warning-level enrichment warnings from the last manifest', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    await writeProjectWithManifest(
      tempRoot,
      'enrichment-warn',
      validManifest({
        enrichmentWarnings: [
          {
            level: 'warning',
            type: 'UNCONSUMED_ENRICHMENT',
            path: ['@skmtc/gen-shadcn-form', '/pet', 'post'],
            message:
              "enrichment entry '@skmtc/gen-shadcn-form → /pet → post' was never consumed — no matching generator or subject in this run (did you mean '/pets'?)",
            suggestion: '/pets'
          },
          {
            level: 'info',
            type: 'SKIPPED_GENERATOR_ENRICHMENT',
            path: ['@skmtc/gen-msw'],
            message:
              "generator '@skmtc/gen-msw' is skipped in this run — its enrichments were not applied"
          }
        ]
      })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const check = result.checks.find(c => c.id === 'project-enrichments/enrichment-warn')
    assertEquals(check?.status, 'warning')
    assertStringIncludes(check?.message ?? '', '1 enrichment warning(s)')
    assertStringIncludes(check?.message ?? '', "did you mean '/pets'?")
    assertStringIncludes(check?.hint ?? '', 'settings.enrichments')
    // The full list (including info entries) rides `data` for agents.
    const data = check?.data?.enrichmentWarnings
    assertEquals(Array.isArray(data) && data.length === 2, true)
  })
})

Deno.test('runDoctor - clean enrichmentWarnings reports ok', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    await writeProjectWithManifest(
      tempRoot,
      'enrichment-clean',
      validManifest({ enrichmentWarnings: [] })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const check = result.checks.find(c => c.id === 'project-enrichments/enrichment-clean')
    assertEquals(check?.status, 'ok')
  })
})

Deno.test('runDoctor - info-only enrichmentWarnings reports ok with a note', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    await writeProjectWithManifest(
      tempRoot,
      'enrichment-info',
      validManifest({
        enrichmentWarnings: [
          {
            level: 'info',
            type: 'SKIPPED_SUBJECT_ENRICHMENT',
            path: ['@skmtc/gen-shadcn-form', '/pets', 'post', 'main'],
            message:
              "enrichment at '@skmtc/gen-shadcn-form → /pets → post → main' targets a skipped item — it was not applied in this run"
          }
        ]
      })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const check = result.checks.find(c => c.id === 'project-enrichments/enrichment-info')
    assertEquals(check?.status, 'ok')
    assertStringIncludes(check?.message ?? '', '1 info note(s)')
  })
})

Deno.test('runDoctor - manifest without enrichmentWarnings skips with a regenerate hint', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    // No `enrichmentWarnings` at all — a manifest written by a core
    // older than 0.28.0. The field is optional in the schema, so the
    // manifest still validates; the check must say why it can't run.
    await writeProjectWithManifest(tempRoot, 'enrichment-old-core', validManifest())

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const check = result.checks.find(c => c.id === 'project-enrichments/enrichment-old-core')
    assertEquals(check?.status, 'skipped')
    assertStringIncludes(check?.message ?? '', 'predates enrichment warnings')
  })
})

Deno.test('runDoctor - warns when a project with a worker.ts has no @skmtc/worker pin', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'no-worker-pin')
    await ensureDir(join(projectPath, '.settings'))
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify({
        imports: {
          '@scope/gen-x': './gen-x/mod.ts' // local generator, no jsr:
        }
      })
    )
    // A generated worker.ts is what makes the missing pin a real
    // problem — it imports '@skmtc/worker', so the next bundle
    // fails to resolve. Pre-bundle projects (no worker.ts) are an
    // ok-noop instead.
    await Deno.writeTextFile(
      join(projectPath, 'worker.ts'),
      "import toWorker from '@skmtc/worker'\n"
    )
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'client.json'),
      JSON.stringify({ settings: { basePath: './src' } })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const workerCheck = result.checks.find(c => c.id === 'project-worker-pin/no-worker-pin')
    assertEquals(workerCheck?.status, 'warning')
    assertStringIncludes(workerCheck?.message ?? '', '@skmtc/worker')
  })
})

Deno.test('runDoctor - reports ok when a project pins @skmtc/worker', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'has-worker-pin')
    await ensureDir(join(projectPath, '.settings'))
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify({
        imports: {
          '@scope/gen-x': './gen-x/mod.ts',
          '@skmtc/worker': 'jsr:@skmtc/worker@0.3.2'
        }
      })
    )
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'client.json'),
      JSON.stringify({ settings: { basePath: './src' } })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const workerCheck = result.checks.find(c => c.id === 'project-worker-pin/has-worker-pin')
    assertEquals(workerCheck?.status, 'ok')
  })
})

Deno.test('runDoctor - a stack on a core with the worker entry passes whatever the CLI core', async () => {
  // The generator stack decides the core (#333): a project on a core that
  // ships @skmtc/core/worker runs it, so a CLI on another minor is fine and
  // no @skmtc/worker pin is needed.
  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'stack-core')
    await ensureDir(join(projectPath, '.settings'))
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify({ imports: { '@skmtc/core': 'jsr:@skmtc/core@9.0.0' } })
    )
    await Deno.writeTextFile(join(projectPath, 'worker.ts'), "import toWorker from '@skmtc/core/worker'\n")
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'client.json'),
      JSON.stringify({ settings: { basePath: './src' } })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })

    const pinCheck = result.checks.find(c => c.id === 'project-core-pin/stack-core')
    assertEquals(pinCheck?.status, 'ok')
    assertStringIncludes(pinCheck?.message ?? '', 'the core its generators pin')

    const workerCheck = result.checks.find(c => c.id === 'project-worker-pin/stack-core')
    assertEquals(workerCheck?.status, 'ok')
    assertStringIncludes(workerCheck?.message ?? '', '@skmtc/core/worker')
  })
})

Deno.test('runDoctor - warns when Deno is below the `deno bundle` floor', async () => {
  await withTempSkmtcRoot(async () => {
    const result = await runDoctor({ cliVersion: '0.1.5', denoVersion: '2.1.4' })
    const denoCheck = result.checks.find(c => c.id === 'deno-version')
    assertEquals(denoCheck?.status, 'warning')
    assertStringIncludes(denoCheck?.message ?? '', '2.4')
  })
})

Deno.test('runDoctor - accepts a Deno version at or above the floor', async () => {
  await withTempSkmtcRoot(async () => {
    const result = await runDoctor({ cliVersion: '0.1.5', denoVersion: '2.7.0' })
    const denoCheck = result.checks.find(c => c.id === 'deno-version')
    assertEquals(denoCheck?.status, 'ok')
  })
})

Deno.test('runDoctor - warns when project pins an incompatible @skmtc/core (friction #7)', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'stale-core')
    await ensureDir(join(projectPath, '.settings'))
    // Pin an old major.minor — the CLI's pin (read from its own
    // deno.json) is `^0.3.0`, so `^0.0.983` is a clear mismatch.
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify({
        imports: {
          '@skmtc/core': 'jsr:@skmtc/core@^0.0.983',
          '@skmtc/gen-zod': 'jsr:@skmtc/gen-zod@^0.0.45'
        }
      })
    )
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'client.json'),
      JSON.stringify({ settings: { basePath: './src' } })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const pinCheck = result.checks.find(c => c.id === 'project-core-pin/stale-core')
    assertEquals(pinCheck?.status, 'warning')
    assertStringIncludes(pinCheck?.message ?? '', 'Major.minor mismatch')
    assertStringIncludes(pinCheck?.hint ?? '', 'No matching export')
  })
})

Deno.test('runDoctor - warns when project has no @skmtc/core pin at all', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'no-core-pin')
    await ensureDir(join(projectPath, '.settings'))
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify({
        imports: {
          // No @skmtc/core — `deno bundle` resolves it transitively
          // and you get whatever's hanging around. Doctor flags it.
          '@skmtc/gen-zod': 'jsr:@skmtc/gen-zod@^0.0.45'
        }
      })
    )
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'client.json'),
      JSON.stringify({ settings: { basePath: './src' } })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const pinCheck = result.checks.find(c => c.id === 'project-core-pin/no-core-pin')
    assertEquals(pinCheck?.status, 'warning')
    assertStringIncludes(pinCheck?.message ?? '', "doesn't pin @skmtc/core")
  })
})

Deno.test('runDoctor - accepts a matching @skmtc/core pin without warning', async () => {
  // Read the CLI's own pin so the test fixture stays in sync with
  // whatever major.minor `@skmtc/core` is currently at. Hardcoding
  // a version here drifts every time core gets bumped.
  const { readCliCorePin, toMajorMinor } = await import('@/lib/doctor-headless.ts')
  const cliPin = readCliCorePin()
  if (cliPin === null) {
    throw new Error('Cannot read CLI @skmtc/core pin; fixture cannot be built.')
  }
  const cliMajorMinor = toMajorMinor(cliPin)
  if (cliMajorMinor === null) {
    throw new Error(`Cannot parse CLI @skmtc/core pin "${cliPin}".`)
  }

  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'good-pin')
    await ensureDir(join(projectPath, '.settings'))
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify({
        imports: {
          // Caret-range at the same major.minor as the CLI's own
          // pin — doctor compares major.minor, so this matches
          // however the CLI's version moves over time.
          '@skmtc/core': `jsr:@skmtc/core@^${cliMajorMinor}.0`
        }
      })
    )
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'client.json'),
      JSON.stringify({ settings: { basePath: './src' } })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })
    const pinCheck = result.checks.find(c => c.id === 'project-core-pin/good-pin')
    assertEquals(pinCheck?.status, 'ok')
  })
})

Deno.test('runDoctor - a remote-only project without a worker.ts passes the pin check', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = join(tempRoot, '.skmtc', 'remote-only')
    await ensureDir(join(projectPath, '.settings'))
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify({
        imports: {
          '@skmtc/gen-zod': 'jsr:@skmtc/gen-zod@^0.0.45'
        }
      })
    )
    await Deno.writeTextFile(
      join(projectPath, '.settings', 'client.json'),
      JSON.stringify({ settings: { basePath: './src' } })
    )

    const result = await runDoctor({ cliVersion: '0.1.5' })

    // No worker.ts yet → the pin check is an ok-noop (the first
    // `skmtc generate` writes worker.ts and the pin together).
    const pinCheck = result.checks.find(c => c.id === 'project-worker-pin/remote-only')
    assertEquals(pinCheck?.status, 'ok')
  })
})

Deno.test('printDoctorResult - text format emits one line per check', async () => {
  const logs = await captureStdout(async () => {
    printDoctorResult(
      {
        skmtcRootPath: '/sk',
        globalStateDir: '/home/x/.skmtc',
        cliVersion: '0.1.5',
        projects: ['a', 'b'],
        summary: 'warning',
        deprecations: [],
        checks: [
          { id: 'check-a', status: 'ok', message: 'a is fine' },
          { id: 'check-b', status: 'warning', message: 'b is dubious', hint: 'do this' }
        ]
      },
      { format: 'text' }
    )
  })
  // Header + 4 fields + blank line + 2 check lines + hint line = 9
  const joined = logs.join('\n')
  assertStringIncludes(joined, 'summary: warning')
  assertStringIncludes(joined, '[ok]')
  assertStringIncludes(joined, '[warn]')
  assertStringIncludes(joined, 'hint: do this')
})

Deno.test('printDoctorResult - json format emits a parseable object', async () => {
  const logs = await captureStdout(async () => {
    printDoctorResult(
      {
        skmtcRootPath: '/sk',
        globalStateDir: '/h/.skmtc',
        cliVersion: '0.1.5',
        projects: [],
        summary: 'ok',
        deprecations: [],
        checks: [{ id: 'c', status: 'ok', message: 'ok' }]
      },
      { format: 'json' }
    )
  })
  assertEquals(logs.length, 1)
  const parsed = JSON.parse(logs[0])
  assertEquals(parsed.summary, 'ok')
  assertEquals(parsed.checks.length, 1)
  assertEquals(parsed.checks[0].id, 'c')
})

Deno.test('runDoctor - hub-auth check reports stored credential shape offline', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    // Point HOME at the temp root so the check reads a hermetic
    // ~/.skmtc/auth.json instead of the operator's real one.
    await withEnv({ HOME: tempRoot }, async () => {
      // 1. No auth.json → skipped.
      const noFile = await runDoctor({ cliVersion: '0.0.0' })
      const skipped = noFile.checks.find(check => check.id === 'hub-auth')
      assertEquals(skipped?.status, 'skipped')

      // 2. Malformed file → warning with the logout/login hint.
      await ensureDir(join(tempRoot, '.skmtc'))
      await Deno.writeTextFile(join(tempRoot, '.skmtc', 'auth.json'), 'not json')
      const malformed = await runDoctor({ cliVersion: '0.0.0' })
      const warning = malformed.checks.find(check => check.id === 'hub-auth')
      assertEquals(warning?.status, 'warning')
      assertStringIncludes(warning?.hint ?? '', 'skmtc logout')

      // 3. Valid file → ok; message shows env + last 4 only, never
      //    the full token.
      await Deno.writeTextFile(
        join(tempRoot, '.skmtc', 'auth.json'),
        JSON.stringify({ env: 'local', token: 'skmtc_pat_secret9876' })
      )
      const valid = await runDoctor({ cliVersion: '0.0.0' })
      const ok = valid.checks.find(check => check.id === 'hub-auth')
      assertEquals(ok?.status, 'ok')
      assertStringIncludes(ok?.message ?? '', 'local')
      assertStringIncludes(ok?.message ?? '', '…9876')
      assertEquals((ok?.message ?? '').includes('skmtc_pat_secret9876'), false)
    })
  })
})

/** A registry answer: `latest`, and when it was published. */
const toCliMeta = (latest: string, publishedAt?: string) => () =>
  Promise.resolve({
    scope: 'skmtc',
    name: 'cli',
    latest,
    versions: {
      [latest]: publishedAt === undefined ? {} : { createdAt: publishedAt }
    }
  })

const hoursAgo = (hours: number): string =>
  new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()

/**
 * The `cli-version-current` check from a doctor run, taken inside a temp
 * root like every other test here. `toRootPath()` walks up `cwd`, so a
 * run outside `withTempSkmtcRoot` reads whatever `.skmtc` the developer
 * happens to have — passing only because these tests assert on one
 * check, and one malformed manifest in someone's scratch project away
 * from a confusing failure in a check they are not testing.
 *
 * `denoVersion` defaults to a gate-ENFORCING version rather than falling
 * through to the ambient one. Leaving it ambient made the outcome depend
 * on the developer's Deno: `heldBack` flips to false on 2.6-2.8 (the flag
 * parses, nothing is held back) and the flag drops out of the printed
 * command on ≤ 2.5.4 — both inside doctor's own >= 2.4.0 supported range,
 * so the suite passed here and failed for someone one minor behind.
 */
const toVersionCheck = async (
  cliVersion: string,
  getLatestCliMeta: Parameters<typeof runDoctorWithRegistry>[0]['getLatestCliMeta'],
  denoVersion: string = '2.9.4'
): Promise<Check> => {
  const found: Check[] = []
  await withTempSkmtcRoot(async () => {
    const result = await runDoctorWithRegistry({
      cliVersion,
      getLatestCliMeta,
      denoVersion
    })
    const check = result.checks.find(c => c.id === 'cli-version-current')
    if (check === undefined) throw new Error('cli-version-current check missing')
    found.push(check)
  })
  return found[0]
}

Deno.test('runDoctor - cli-version-current is ok on the latest release', async () => {
  const check = await toVersionCheck('0.9.41', toCliMeta('0.9.41', hoursAgo(48)))

  assertEquals(check.status, 'ok')
  assertStringIncludes(check.message, 'latest published')
})

Deno.test('runDoctor - cli-version-current names the age gate for a fresh release', async () => {
  // The silent case: an unpinned `deno install` inside the window
  // resolves the older version and reports success, so doctor has to say
  // why a plain reinstall will not move it.
  const check = await toVersionCheck('0.9.40', toCliMeta('0.9.41', hoursAgo(2)))

  assertEquals(check.status, 'warning')
  assertStringIncludes(check.message, '0.9.40 is behind')
  assertStringIncludes(check.hint ?? '', 'minimum-dependency-age')
  assertStringIncludes(check.hint ?? '', '--minimum-dependency-age=0')
  assertStringIncludes(check.hint ?? '', '2 hours ago')
  assertEquals(check.data?.heldBack, true)
})

Deno.test('runDoctor - cli-version-current omits the age note once the window has passed', async () => {
  const check = await toVersionCheck('0.9.40', toCliMeta('0.9.41', hoursAgo(72)))

  assertEquals(check.status, 'warning')
  assertEquals(check.data?.heldBack, false)
  assertEquals(check.hint?.includes('window'), false)
  // The flag stays in the command regardless — it is a no-op once the
  // release is old enough, and wrong to drop from a copied command.
  assertStringIncludes(check.hint ?? '', '--minimum-dependency-age=0')
})

Deno.test('runDoctor - cli-version-current accepts a build ahead of the registry', async () => {
  const check = await toVersionCheck('0.10.0', toCliMeta('0.9.41', hoursAgo(48)))

  assertEquals(check.status, 'ok')
  assertStringIncludes(check.message, 'ahead of the published')
})

Deno.test('runDoctor - cli-version-current skips when the registry is unreachable', async () => {
  const check = await toVersionCheck('0.9.40', () => Promise.resolve(undefined))

  assertEquals(check.status, 'skipped')
  // Offline is not a failure: doctor still reports every other check.
  assertStringIncludes(check.message, 'Could not reach')
})

Deno.test('runDoctor - a malformed JSR_URL is an error naming it, online and offline', async () => {
  // Doctor is the command you run to diagnose a bad JSR_URL. The fault is
  // definite (registry commands refuse to start), and no request was sent, so
  // it is neither `skipped` nor a connectivity problem.
  await withEnv({ JSR_URL: 'not-a-url' }, async () => {
    for (const offline of [false, true]) {
      const found: Check[] = []
      let summary = ''
      await withTempSkmtcRoot(async () => {
        const result = await runDoctorWithRegistry({
          cliVersion: '0.9.40',
          offline,
          getLatestCliMeta: () => Promise.resolve(undefined)
        })
        summary = result.summary
        found.push(...result.checks.filter(c => c.id === 'cli-version-current'))
      })
      assertEquals(found[0].status, 'error')
      assertEquals(summary, 'error')
      assertStringIncludes(found[0].message, 'JSR_URL')
      assertEquals(found[0].message.includes('Could not reach'), false)
    }
  })
})

Deno.test('runDoctor - cli-version-current survives a registry answering the wrong shape', async () => {
  // A mirror or proxy behind JSR_URL answering 200 with a JSON error
  // object. Doctor is the "everything else is broken" command, so an
  // unreadable answer must be one `skipped` line, not a throw that takes
  // the other twelve checks with it.
  const check = await toVersionCheck('0.9.40', () =>
    Promise.resolve(JSON.parse('{"error":"nope"}'))
  )

  assertEquals(check.status, 'skipped')
})

Deno.test('runDoctor - cli-version-current survives a rejected registry lookup', async () => {
  const check = await toVersionCheck('0.9.40', () => Promise.reject(new Error('socket hang up')))

  assertEquals(check.status, 'skipped')
})

Deno.test('runDoctor - cli-version-current treats a future publish time as inside the window', async () => {
  // A machine whose clock lags the registry by a minute. The release
  // landed moments ago — the deepest part of the window, and the exact
  // case this check exists to explain.
  const check = await toVersionCheck('0.9.40', toCliMeta('0.9.41', hoursAgo(-0.02)))

  assertEquals(check.status, 'warning')
  assertEquals(check.data?.heldBack, true)
  assertStringIncludes(check.hint ?? '', 'published a moment ago')
})

Deno.test('runDoctor - cli-version-current tolerates a missing publish time', async () => {
  const check = await toVersionCheck('0.9.40', toCliMeta('0.9.41'))

  assertEquals(check.status, 'warning')
  assertEquals(check.data?.heldBack, false)
})

Deno.test('runDoctor - cli-version-current names no gate on a Deno that has none', async () => {
  // 2.5.5-2.8 parse the flag but hold nothing back. Naming the window
  // here would explain a cause that does not exist on this runtime, and
  // the command still carries the flag because it is a harmless no-op.
  const check = await toVersionCheck('0.9.40', toCliMeta('0.9.41', hoursAgo(2)), '2.7.0')

  assertEquals(check.status, 'warning')
  assertEquals(check.data?.heldBack, false)
  assertEquals(check.hint?.includes('window'), false)
  assertStringIncludes(check.hint ?? '', '--minimum-dependency-age=0')
})

/**
 * Every check id, read out of the source the docs point at. Both
 * spellings appear: a plain literal (`id: 'deno-version'`) for a
 * workspace check, and a template (`id: \`project-worker-pin/${name}\``)
 * for a per-project one, which the docs write as
 * `project-worker-pin/<project>`.
 */
const toCheckIds = async (): Promise<string[]> => {
  const sources = ['doctor-headless.ts', 'doctor-anchors.ts']
  const ids = new Set<string>()
  for (const source of sources) {
    const text = await Deno.readTextFile(new URL(source, import.meta.url))
    for (const match of text.matchAll(/\bid = `([a-z-]+)\/\$\{/g)) ids.add(match[1])
    for (const match of text.matchAll(/\bid: `([a-z-]+)\/\$\{/g)) ids.add(match[1])
    for (const match of text.matchAll(/\bid: '([a-z-]+)'/g)) ids.add(match[1])
  }
  return [...ids].sort()
}

Deno.test('runDoctor - --offline says it was skipped by request, not that the network failed', async () => {
  // `--offline` never attempts the lookup, so reporting a connectivity
  // problem would have an agent tell the user about a failure that did
  // not happen — in the command whose value is naming an accurate cause.
  const checks: Check[] = []
  await withTempSkmtcRoot(async () => {
    const result = await runDoctorWithRegistry({
      cliVersion: '0.9.40',
      offline: true,
      getLatestCliMeta: () => {
        throw new Error('the registry must not be consulted')
      }
    })
    const check = result.checks.find(c => c.id === 'cli-version-current')
    if (check === undefined) throw new Error('cli-version-current check missing')
    checks.push(check)
  })

  assertEquals(checks[0].status, 'skipped')
  assertStringIncludes(checks[0].message, 'Skipped by --offline')
  assertEquals(checks[0].message.includes('Could not reach'), false)
})

Deno.test('runDoctor - on a Deno without the gate, the hint neither claims nor prints the flag', async () => {
  // Deno < 2.9 enforces no holdback, and <= 2.5.4 rejects the flag as an
  // unknown argument. Claiming the flag is the fix while handing over a
  // command that omits it is the contradiction to avoid — and doctor's
  // own floor (2.4.0) puts such a reader inside the supported range.
  const check = await toVersionCheck('0.9.40', toCliMeta('0.9.41', hoursAgo(2)), '2.5.0')

  assertEquals(check.status, 'warning')
  assertEquals(check.data?.heldBack, false)
  assertEquals(check.hint?.includes('--minimum-dependency-age=0'), false)
})

Deno.test('runDoctor - on a gate-enforcing Deno the hint both claims and prints the flag', async () => {
  const check = await toVersionCheck('0.9.40', toCliMeta('0.9.41', hoursAgo(2)), '2.9.4')

  assertEquals(check.data?.heldBack, true)
  assertStringIncludes(check.hint ?? '', '--minimum-dependency-age=0')
})

Deno.test('doctor - every check id is documented in both catalogues', async () => {
  // The docs are what an agent reads to reason about a check without
  // running it, and two files carry the same table: the reference page
  // and the `doctor-checks` topic of `skmtc guide`. Adding a check
  // without a row makes it invisible to exactly those readers — which is
  // how `cli-version-current` shipped undocumented in review.
  const catalogues = ['../../docs/reference/cli/doctor.md', '../guide/reference.md']
  const ids = await toCheckIds()
  // Guard the guard: a broken extraction would vacuously pass.
  assertEquals(ids.length > 10, true)
  assertEquals(ids.includes('cli-version-current'), true)

  for (const catalogue of catalogues) {
    const text = await Deno.readTextFile(new URL(catalogue, import.meta.url))
    const undocumented = ids.filter(id => !text.includes(`\`${id}`))
    assertEquals(undocumented, [], `undocumented in ${catalogue}`)
  }
})

Deno.test('runDoctor - errors when the module graph resolves two copies of @skmtc/core', async () => {
  // The project pin (0.1.0) matches the worker's, so project-core-pin
  // alone would pass; the generator brings in core 0.2.0.
  await withJsrRegistryServer(twoCoreRegistry, async () => {
    await withRegistryProject({ generatorVersion: '0.2.0' }, async ({ projectName }) => {
      // The refused bundle resolves the graph and writes deno.lock, which
      // doctor then reads without writing.
      await assertRejects(async () =>
        bundleHeadless({ skmtcRoot: await SkmtcRoot.open(new Manager()), projectName })
      )

      const result = await runDoctor({ cliVersion: '0.1.5', checkModuleGraph })

      const check = result.checks.find(c => c.id === `project-package-copies/${projectName}`)
      assertEquals(check?.status, 'error')
      assertStringIncludes(check?.message ?? '', '@skmtc/core 0.1.0 ← @skmtc/worker@0.1.0')
      assertStringIncludes(check?.message ?? '', '@skmtc/core 0.2.0 ← @skmtc/gen-a@0.2.0')
      assertStringIncludes(check?.hint ?? '', 'empty files')
      assertEquals(check?.data?.source, 'module-graph')
      assertEquals(result.summary, 'error')
    })
  })
})

Deno.test('runDoctor - skips the package-copies check after a pin edit, and leaves deno.lock alone', async () => {
  await withJsrRegistryServer(twoCoreRegistry, async () => {
    await withRegistryProject(
      { generatorVersion: '0.1.0' },
      async ({ projectName, projectPath }) => {
        await bundleHeadless({ skmtcRoot: await SkmtcRoot.open(new Manager()), projectName })
        const lockPath = join(projectPath, 'deno.lock')
        const lock = await Deno.readTextFile(lockPath)

        // A pin edit since the last build: doctor reports that it can't
        // read the graph rather than rewriting the lockfile to the new pins.
        const denoJsonPath = join(projectPath, 'deno.json')
        const denoJson = JSON.parse(await Deno.readTextFile(denoJsonPath))
        denoJson.imports['@skmtc/gen-b'] = 'jsr:@skmtc/gen-b@0.1.0'
        await Deno.writeTextFile(denoJsonPath, JSON.stringify(denoJson))

        const result = await runDoctor({ cliVersion: '0.1.5', checkModuleGraph })

        const check = result.checks.find(c => c.id === `project-package-copies/${projectName}`)
        assertEquals(check?.status, 'skipped')
        assertStringIncludes(check?.message ?? '', 'deno.lock')
        assertEquals(await Deno.readTextFile(lockPath), lock)
      }
    )
  })
})

Deno.test('runDoctor - names the importers of the one @skmtc/core', async () => {
  await withJsrRegistryServer(twoCoreRegistry, async () => {
    await withRegistryProject({ generatorVersion: '0.1.0' }, async ({ projectName }) => {
      await bundleHeadless({ skmtcRoot: await SkmtcRoot.open(new Manager()), projectName })

      const result = await runDoctor({ cliVersion: '0.1.5', checkModuleGraph })

      const check = result.checks.find(c => c.id === `project-package-copies/${projectName}`)
      assertEquals(check?.status, 'ok')
      assertStringIncludes(
        check?.message ?? '',
        '@skmtc/core 0.1.0 ← @skmtc/gen-a@0.1.0, @skmtc/worker@0.1.0'
      )
    })
  })
})

const writePackageCopiesProject = async (
  tempRoot: string,
  { clientJson }: { clientJson?: Record<string, unknown> }
): Promise<string> => {
  const projectPath = join(tempRoot, '.skmtc', 'api')
  await ensureDir(join(projectPath, '.settings'))
  await Deno.writeTextFile(join(projectPath, 'deno.json'), JSON.stringify({ imports: {} }))
  await Deno.writeTextFile(
    join(projectPath, '.settings', 'client.json'),
    JSON.stringify(clientJson ?? { settings: { basePath: 'src' } })
  )
  return projectPath
}

const singleCoreGraph: PackageCopiesCheck = {
  type: 'single-copies',
  packages: [
    { name: '@skmtc/core', copies: [{ version: '0.29.0', importedBy: ['@skmtc/worker@0.3.56'] }] }
  ]
}

Deno.test('runDoctor - --offline skips the package-copies check and never resolves the graph', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    await writePackageCopiesProject(tempRoot, {})
    const graphCalls: string[] = []

    const result = await runDoctor({
      cliVersion: '0.1.5',
      offline: true,
      checkModuleGraph: projectPath => {
        graphCalls.push(projectPath)
        return Promise.resolve(singleCoreGraph)
      }
    })

    const check = result.checks.find(c => c.id === 'project-package-copies/api')
    assertEquals(graphCalls, [])
    assertEquals(check?.status, 'skipped')
    assertStringIncludes(check?.message ?? '', '--offline')
  })
})

Deno.test('runDoctor - skips the package-copies check for a project that generates remotely', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    await writePackageCopiesProject(tempRoot, {
      clientJson: { serverUrl: 'https://stack.example', settings: { basePath: 'src' } }
    })

    const result = await runDoctor({ cliVersion: '0.1.5' })

    const check = result.checks.find(c => c.id === 'project-package-copies/api')
    assertEquals(check?.status, 'skipped')
    assertStringIncludes(check?.message ?? '', 'serverUrl')
  })
})

Deno.test('runDoctor - skips the package-copies check when the module graph can not be read', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    await writePackageCopiesProject(tempRoot, {})

    const result = await runDoctor({ cliVersion: '0.1.5' })

    const check = result.checks.find(c => c.id === 'project-package-copies/api')
    assertEquals(check?.status, 'skipped')
    assertStringIncludes(check?.message ?? '', 'not resolved in tests')
  })
})

const needsB = { id: '@acme/gen-a', inserts: { '@acme/gen-b': '0.1.0' } }
const genB = { id: '@acme/gen-b' }

/** The `project-required-generators` check, read from the real project. It must write no file there. */
const runRequiredGeneratorsCheck = async (projectPath: string): Promise<Check | undefined> => {
  const before = await toProjectSnapshot(projectPath)
  const { checks } = await runDoctor({
    cliVersion: '0.1.5',
    findMissing: findMissingGenerators
  })

  assertEquals(await toProjectSnapshot(projectPath), before)
  return checks.find(({ id }) => id === 'project-required-generators/api')
}

Deno.test('runDoctor - required-generators fails for a published generator, and its fix works', async () => {
  // A newer gen-a is out: the fix must not update the project to it.
  const registry = toStackRegistry([needsB, genB, { id: '@acme/gen-a', version: '0.2.0' }])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject(
      { imports: { '@acme/gen-a': 'jsr:@acme/gen-a@0.1.0' } },
      async ({ projectPath, projectName, openRoot, readJson }) => {
        const check = await runRequiredGeneratorsCheck(projectPath)

        assertEquals(check?.status, 'error')
        assertStringIncludes(check?.message ?? '', '@acme/gen-b ← @acme/gen-a')
        const command = check?.hint?.match(/`skmtc install (\S+) api`/)
        assertEquals(command?.[1], '@acme/gen-a@0.1.0')

        await installHeadless({
          skmtcRoot: await openRoot(),
          projectName,
          generators: [command?.[1] ?? ''],
          bundleFn: () => Promise.resolve({ type: 'bundled', projectName, bundlePath: '' })
        })
        assertEquals(await readJson('.settings/skmtc.config.json'), {
          settings: { basePath: 'src', skip: ['@acme/gen-b'] }
        })
        assertEquals((await runRequiredGeneratorsCheck(projectPath))?.status, 'ok')
      }
    )
  })
})

Deno.test('runDoctor - required-generators names the resolved version for a range a shell would change', async () => {
  // Not the lowest version of `^0.1.0`, which is what cmd.exe makes of it.
  const registry = toStackRegistry([needsB, genB, { ...needsB, version: '0.1.5' }])

  for (const range of ['*', '^0.1.0', '~0.1.0', '0.1']) {
    await withJsrRegistryServer(registry, async () => {
      await withStackProject(
        { imports: { '@acme/gen-a': `jsr:@acme/gen-a@${range}` } },
        async ({ projectPath }) => {
          const check = await runRequiredGeneratorsCheck(projectPath)
          assertStringIncludes(check?.hint ?? '', '`skmtc install @acme/gen-a@0.1.5 api`')
        }
      )
    })
  }
})

Deno.test('runDoctor - required-generators fails for a project that is a member of a workspace', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
    await withStackProject(
      {
        imports: { '@acme/gen-a': 'jsr:@acme/gen-a@0.1.0' },
        files: { '../../deno.json': JSON.stringify({ workspace: ['./.skmtc/api'] }) }
      },
      async ({ projectPath }) => {
        const check = await runRequiredGeneratorsCheck(projectPath)

        assertEquals(check?.status, 'error')
        assertStringIncludes(check?.message ?? '', '@acme/gen-b ← @acme/gen-a')
        // Nor does it write the lock at the root.
        assertEquals(existsSync(join(projectPath, '..', '..', 'deno.lock')), false)
      }
    )
  })
})

Deno.test('runDoctor - required-generators for a local generator names the missing one and the skip entry', async () => {
  const registry = toStackRegistry([genB, { ...genB, version: '0.2.0' }])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject(
      {
        imports: { '@acme/gen-a': './gen-a/mod.ts' },
        workspace: ['./gen-a'],
        files: {
          'gen-a/deno.json': JSON.stringify({
            name: '@acme/gen-a',
            version: '0.1.0',
            exports: './mod.ts',
            imports: { '@acme/gen-b': 'jsr:@acme/gen-b@0.1.0' }
          }),
          'gen-a/mod.ts': [
            "import { Projection } from '@acme/gen-b'",
            "export default { id: '@acme/gen-a', projections: [Projection] }",
            ''
          ].join('\n')
        }
      },
      async ({ projectPath }) => {
        const check = await runRequiredGeneratorsCheck(projectPath)

        assertEquals(check?.status, 'error')
        assertStringIncludes(check?.message ?? '', '@acme/gen-b ← @acme/gen-a')
        assertStringIncludes(check?.hint ?? '', '`skmtc install @acme/gen-b@0.1.0 api`')
        assertStringIncludes(check?.hint ?? '', 'add "@acme/gen-b" to settings.skip')
        assertStringIncludes(check?.hint ?? '', 'skmtc.config.json')
        assertEquals(check?.hint?.includes('install @acme/gen-a'), false)
      }
    )
  })
})

Deno.test('runDoctor - required-generators for local generators names the highest version', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const projectPath = await writePackageCopiesProject(tempRoot, {})
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify({ imports: { '@acme/gen-a': './gen-a/mod.ts', '@acme/gen-d': './gen-d/mod.ts' } })
    )
    const toNeeding = (generatorId: string, version: string) => ({
      generatorId,
      resolved: [{ version, registryVersion: version }]
    })

    const { checks } = await runDoctor({
      cliVersion: '0.1.5',
      findMissing: () =>
        Promise.resolve([
          {
            generatorId: '@acme/gen-b',
            neededBy: [toNeeding('@acme/gen-a', '0.9.0'), toNeeding('@acme/gen-d', '0.10.0')],
            hasEntry: false
          }
        ])
    })

    const check = checks.find(({ id }) => id === 'project-required-generators/api')
    assertStringIncludes(check?.hint ?? '', '`skmtc install @acme/gen-b@0.10.0 api`')
  })
})

Deno.test('runDoctor - required-generators reads the workspace member that the build uses', async () => {
  // The published gen-x declares nothing. The member declares gen-b.
  await withJsrRegistryServer(toStackRegistry([{ id: '@acme/gen-x' }, genB]), async () => {
    await withStackProject(
      { imports: { '@acme/gen-x': 'jsr:@acme/gen-x@^0.1.0' }, files: workspaceMemberFiles },
      async ({ projectPath }) => {
        const check = await runRequiredGeneratorsCheck(projectPath)

        assertEquals(check?.status, 'error')
        assertStringIncludes(check?.message ?? '', '@acme/gen-b ← @acme/gen-x')
      }
    )
  })
})

type UnreadableProject = {
  name: string
  imports: Record<string, string>
  files: Record<string, string>
  reason: RegExp
}

const unreadableProjects: UnreadableProject[] = [
  {
    name: 'an import that does not resolve',
    imports: { '@acme/gen-a': './gen-a/mod.ts' },
    files: { 'gen-a/mod.ts': "import '@acme/gen-b'\nexport default { id: '@acme/gen-a' }\n" },
    // Without a package name, a local generator is named by its folder.
    reason: /could not resolve "@acme\/gen-b".*imported by gen-a/s
  },
  {
    name: 'a package that is not published',
    imports: { '@acme/gen-a': 'jsr:@acme/gen-a@0.1.0' },
    files: {},
    reason: /could not load jsr:@acme\/gen-a@0\.1\.0/
  },
  {
    name: 'an entry that throws',
    imports: { '@acme/gen-a': './gen-a/mod.ts' },
    files: { 'gen-a/mod.ts': "throw new Error('broken entry')\nexport default {}\n" },
    reason: /broken entry/
  },
  {
    name: 'an entry with no id',
    imports: { '@acme/gen-a': './gen-a/mod.ts' },
    files: { 'gen-a/mod.ts': 'export default {}\n' },
    reason: /has no id/
  },
  {
    name: 'a deno.json that is not JSON',
    imports: {},
    files: { 'deno.json': '{' },
    reason: /JSON/
  }
]

unreadableProjects.forEach(({ name, imports, files, reason }) => {
  Deno.test(`runDoctor - required-generators has a clear result for ${name}`, async () => {
    await withJsrRegistryServer(toStackRegistry([]), async () => {
      await withStackProject({ imports, files }, async ({ projectPath }) => {
        const check = await runRequiredGeneratorsCheck(projectPath)

        assertEquals(check?.status, 'skipped')
        assertStringIncludes(check?.message ?? '', 'Could not tell which generators project "api" needs.')
        assertMatch(check?.message ?? '', reason)
        assertEquals(check?.message.includes('    at '), false)
      })
    })
  })
})

Deno.test('runDoctor - required-generators reads one project at a time', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    for (const name of ['api', 'shop', 'admin']) {
      await ensureDir(join(tempRoot, '.skmtc', name))
      await Deno.writeTextFile(join(tempRoot, '.skmtc', name, 'deno.json'), '{}')
    }
    const running = new Set<string>()
    const runningCounts: number[] = []

    await runDoctor({
      cliVersion: '0.1.5',
      findMissing: async ({ projectPath }) => {
        running.add(projectPath)
        runningCounts.push(running.size)
        await new Promise(resolve => setTimeout(resolve, 5))
        running.delete(projectPath)
        return []
      }
    })

    assertEquals(runningCounts, [1, 1, 1])
  })
})

Deno.test('runDoctor - required-generators is ok for a project with no generators', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    await writePackageCopiesProject(tempRoot, {})

    const result = await runDoctor({ cliVersion: '0.1.5', findMissing: findMissingGenerators })

    const check = result.checks.find(c => c.id === 'project-required-generators/api')
    assertEquals(check?.status, 'ok')
  })
})

Deno.test('runDoctor - required-generators is skipped by --offline and by serverUrl', async () => {
  await withTempSkmtcRoot(async tempRoot => {
    const findMissing = () => Promise.reject(new Error('must not be called'))

    await writePackageCopiesProject(tempRoot, {})
    const offline = await runDoctor({ cliVersion: '0.1.5', offline: true, findMissing })
    const offlineCheck = offline.checks.find(c => c.id === 'project-required-generators/api')
    assertEquals(offlineCheck?.status, 'skipped')
    assertStringIncludes(offlineCheck?.message ?? '', '--offline')

    await writePackageCopiesProject(tempRoot, {
      clientJson: { serverUrl: 'https://stack.example', settings: { basePath: 'src' } }
    })
    const remote = await runDoctor({ cliVersion: '0.1.5', findMissing })
    const remoteCheck = remote.checks.find(c => c.id === 'project-required-generators/api')
    assertEquals(remoteCheck?.status, 'skipped')
    assertStringIncludes(remoteCheck?.message ?? '', 'serverUrl')
  })
})

Deno.test('toLowerBound - an exact version from a caret range or an exact pin, null otherwise', () => {
  assertEquals(toLowerBound('jsr:@skmtc/core@^0.29.0', '@skmtc/core'), '0.29.0')
  assertEquals(toLowerBound('jsr:@skmtc/core@0.29.0', '@skmtc/core'), '0.29.0')
  assertEquals(toLowerBound('jsr:@skmtc/core@~0.29.0', '@skmtc/core'), null)
  assertEquals(toLowerBound('jsr:@skmtc/core@>=0.29.0', '@skmtc/core'), null)
  assertEquals(toLowerBound('jsr:@skmtc/core@0.29', '@skmtc/core'), null)
  assertEquals(toLowerBound('jsr:@skmtc/worker@^0.3.57', '@skmtc/core'), null)
  assertEquals(toLowerBound('../core/mod.ts', '@skmtc/core'), null)
})

Deno.test('toLockedVersion - reads the resolved version, not the normalized range key', () => {
  const lock = JSON.stringify(
    {
      version: '5',
      specifiers: {
        'jsr:@skmtc/cli@0.9.51': '0.9.51',
        'jsr:@skmtc/core@0.29': '0.29.1'
      },
      jsr: { '@skmtc/cli@0.9.51': { dependencies: ['jsr:@skmtc/core@0.29'] } }
    },
    null,
    2
  )

  assertEquals(toLockedVersion(lock, '@skmtc/core'), '0.29.1')
  assertEquals(toLockedVersion(lock, '@skmtc/cli'), '0.9.51')
  assertEquals(toLockedVersion(lock, '@skmtc/worker'), null)
})
