import { join } from '@std/path/join'
import { rootDenoJson } from '@skmtc/core/DenoJson'
import type { ClientSettings } from '@skmtc/core/Settings'
import { toDependencyAgeArgs } from '@/lib/dependency-age.ts'
import { toGraphRefusal } from '@/lib/duplicate-packages.ts'
import { parseOrExplain } from '@/lib/parse-or-explain.ts'
import { toEngineSettings } from '@/lib/project-config.ts'
import { toGeneratorIds } from '@/lib/root-deno-json.ts'

type RunDebugSessionArgs = {
  /** Absolute path to the project dir (`.skmtc/<project>`). */
  projectPath: string
  /** The parsed, clone-safe schema document (`{ type: 'oas', value }`). */
  document: unknown
  /** The project's `skmtc.config.json#settings`. */
  clientSettings: ClientSettings | undefined
  /** Run to completion immediately, without waiting for a debugger to attach. */
  auto: boolean
}

/**
 * The debug harness — the program `deno run --config <project>/deno.json` runs.
 *
 * Unlike normal `generate` (which runs the compiled `bundle.js` inside a sandboxed
 * Worker), `--debug` runs the generators **in this isolate**. That is the whole
 * point: with `--config <project>/deno.json` the harness resolves the project's own
 * import map, so `@skmtc/core` and each `@skmtc/gen-*` clone load as their own
 * source modules and breakpoints in generator `.ts` files bind 1:1 — no worker, no
 * bundle, no source maps, and a plain `--inspect-wait` gives the standard
 * "wait for the debugger, then run" flow (no bespoke handshake).
 *
 * It reconstructs the generator set the same way `worker.ts` does — the
 * `@skmtc/gen-*` entries in the project's import map, each default-exporting its
 * generator keyed by `id` — then calls `toArtifacts` with `inspect: true` so a
 * paused debugger can read the live `context.inspectedFiles` map.
 *
 * `--debug` is **non-destructive**: it generates in memory and writes only the
 * inspection snapshot, never the output tree (repeated debug runs must not churn
 * the repo). Use plain `skmtc generate` to write files.
 */
const DEBUG_HARNESS_SOURCE = `
import { StackTrail, toArtifacts } from '@skmtc/core'

const [payloadPath, inspectionPath] = Deno.args
const payload = JSON.parse(Deno.readTextFileSync(payloadPath))
const { document, clientSettings, generatorIds } = payload

// The generators of the project, as the CLI read them from its import map: the
// set that worker.ts builds. Running them in THIS isolate is what makes
// breakpoints bind directly.
const gens = []
for (const key of generatorIds) {
  const mod = await import(key)
  if (mod.default) gens.push(mod.default)
}
console.error('Debugging ' + gens.length + ' generator(s): ' + gens.map(g => g.id).join(', '))

const result = toArtifacts({
  traceId: 'debug',
  spanId: 'debug',
  startAt: Date.now(),
  document,
  settings: clientSettings,
  stackTrail: new StackTrail(['debug', 'debug']),
  toGeneratorConfigMap: () => Object.fromEntries(gens.map(g => [g.id, g])),
  silent: false,
  inspect: true
})

const artifacts = result.artifacts ?? {}

// Non-destructive: write only the inspection snapshot (rendered text + the live
// object graph, keyed by path) — never the output tree.
if (inspectionPath) {
  Deno.writeTextFileSync(
    inspectionPath,
    JSON.stringify({ artifacts, inspection: result.inspection, sidecars: {} })
  )
}

const inspectionFiles = result.inspection
  ? Object.keys(result.inspection).filter(key => key !== '__class').length
  : 0
console.error('Generation complete — ' + Object.keys(artifacts).length + ' file(s) generated (in memory).')
if (inspectionPath) {
  console.error('Inspection snapshot: ' + inspectionFiles + ' file(s) -> ' + inspectionPath)
}
`

/**
 * The generators of a project, by the rule that `skmtc generate` uses
 * (`toGeneratorIds`): each import whose package name starts with `gen-`, in
 * any scope. A debug run needs the same set, because an insert fails when the
 * generator it names has no entry in the stack.
 */
const readGeneratorIds = async (projectPath: string): Promise<string[]> => {
  const denoJsonPath = join(projectPath, 'deno.json')
  const { imports } = parseOrExplain(
    rootDenoJson,
    JSON.parse(await Deno.readTextFile(denoJsonPath)),
    `deno.json at ${denoJsonPath}`
  )

  return toGeneratorIds(imports)
}

type ToDebugGraphRefusalArgs = {
  projectName: string
  /** Absolute path to the project dir (`.skmtc/<project>`). */
  projectPath: string
}

/**
 * The refusal for a debug run whose module graph holds two copies, or
 * `undefined` when it holds one. The harness imports its generators
 * dynamically, which `deno info` can't follow, so the check resolves a
 * temporary `worker.ts` that imports the same modules statically:
 * `@skmtc/core` and each generator of the project. The project's own
 * `worker.ts` is not needed.
 */
export const toDebugGraphRefusal = async ({
  projectName,
  projectPath
}: ToDebugGraphRefusalArgs): Promise<string | undefined> => {
  const generatorKeys = await readGeneratorIds(projectPath)

  const directory = await Deno.makeTempDir({ prefix: 'skmtc-debug-' })
  try {
    const entryPath = join(directory, 'worker.ts')
    await Deno.writeTextFile(
      entryPath,
      ['@skmtc/core', ...generatorKeys].map(key => `import '${key}'\n`).join('')
    )
    return await toGraphRefusal({ projectName, projectPath, options: { entryPath } })
  } finally {
    await Deno.remove(directory, { recursive: true })
  }
}

/**
 * Run a debuggable generation.
 *
 * Writes the harness + the schema payload to temp files and runs
 * `deno run --config <project>/deno.json [--inspect-wait] <harness> <payload>`.
 * With `auto`, it runs straight through; otherwise Deno waits for a debugger to
 * attach (the URL is printed on stderr, standard `--inspect-wait` behaviour) and
 * runs on attach. Resolves with the subprocess exit code.
 */
export const runDebugSession = async ({
  projectPath,
  document,
  clientSettings,
  auto
}: RunDebugSessionArgs): Promise<number> => {
  const harnessPath = await Deno.makeTempFile({ prefix: 'skmtc-debug-', suffix: '.ts' })
  await Deno.writeTextFile(harnessPath, DEBUG_HARNESS_SOURCE)

  const payloadPath = await Deno.makeTempFile({ prefix: 'skmtc-payload-', suffix: '.json' })
  await Deno.writeTextFile(
    payloadPath,
    JSON.stringify({
      document,
      clientSettings: toEngineSettings(clientSettings),
      generatorIds: await readGeneratorIds(projectPath)
    })
  )

  const inspectionPath = await Deno.makeTempFile({ prefix: 'skmtc-inspection-', suffix: '.json' })

  // The harness resolves the project's pins, which name `@skmtc/*`
  // versions that can be younger than Deno's dependency-age cutoff — the
  // same holdback `deno bundle` has to clear. Without the flag a debug run
  // against a freshly released stack fails to resolve before it can pause.
  const args = [
    'run',
    ...toDependencyAgeArgs(),
    '--config',
    join(projectPath, 'deno.json'),
    '-A'
  ]
  if (!auto) {
    // Standard "pause until a debugger connects, then run" — the same flow as
    // `node --inspect-brk`. Deno prints the ws:// URL on stderr; on attach the
    // generators run and breakpoints in generator .ts files hit.
    args.push('--inspect-wait=127.0.0.1:0')
  }
  args.push(harnessPath, payloadPath, inspectionPath)

  if (!auto) {
    console.log(
      '\nGenerating under the debugger — Deno will wait for a debugger to attach, then run.'
    )
    console.log('Set breakpoints in your generator .ts files; generation starts on attach.\n')
  }

  const command = new Deno.Command('deno', {
    args,
    env: { ...Deno.env.toObject() },
    stdout: 'inherit',
    stderr: 'inherit'
  })

  const child = command.spawn()
  const status = await child.status

  await Deno.remove(harnessPath).catch(() => {})
  await Deno.remove(payloadPath).catch(() => {})
  return status.code
}
