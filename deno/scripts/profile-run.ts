/**
 * Measures a generate run (`toArtifacts` without `onArtifact`) of the
 * published generators in `GENERATORS` on OpenAPI documents in JSON.
 *
 * For each document it prints:
 *   - the share of a warm run in each function of `TRACKED`, including what the
 *     function calls, from a CPU profile with 0.25 ms sampling. One table has
 *     V8 as it ships. The other has inlining off, because the profile does not
 *     show a function that TurboFan inlined into its caller.
 *   - the time of the first and of the second (warm) run in a process, with no
 *     profiler
 *   - a digest of the output, compared file by file
 *
 * Run from `deno/`, on local core (`deno/core`):
 *
 *   deno run -A scripts/profile-run.ts <spec.json>...
 *
 * To compare it with a change, copy core, edit the copy and name it:
 *
 *   mkdir /tmp/change && cp -R core /tmp/change/core
 *   deno run -A scripts/profile-run.ts <spec.json> --change /tmp/change/core
 *
 * To measure core of a commit, run this in the repository root and give
 * `--core <empty directory>/deno/core`:
 *
 *   git archive <commit> deno/core | tar -x -C <empty directory>
 *
 * Options: `--core <directory>`, `--change <directory>`, `--profiles <n>` (3),
 * `--times <n>` (9), `--settings <file>` for client settings in JSON, as
 * `toArtifacts` takes them, and `--out <directory>` (a temporary one) for
 * `report.md`, `results.json`, the `.cpuprofile` files and the digest of each
 * file.
 *
 * A run in which a subject throws gives no files. Its report names those
 * subjects, and settings that `skip` them make a run with output.
 *
 * A YAML document becomes JSON with:
 *
 *   deno eval --no-lock "import { parse } from 'jsr:@std/yaml'; console.log(JSON.stringify(parse(await Deno.readTextFile(Deno.args[0]), { schema: 'json' })))" spec.yaml > spec.json
 *
 * Each process gets an import map that sends the `@skmtc/core` imports of the
 * generators to a copy of the core directory, made outside the workspace so
 * that no local package takes the place of a published one. The script stops
 * if the module graph still holds another core: with two, the engine leaves out
 * definitions with no error (#159). With new versions in `GENERATORS`, set
 * `CORE_SPECIFIERS` to what they import.
 */

import { clientSettings, StackTrail, toArtifacts } from '@skmtc/core'
import { copy } from '@std/fs'
import { basename, join, resolve, toFileUrl } from '@std/path'
import { Session } from 'node:inspector/promises'
import { parseArgs } from 'node:util'
import * as v from 'valibot'

const GENERATORS = [
  'jsr:@skmtc/gen-typescript@0.2.32',
  'jsr:@skmtc/gen-zod@0.6.5',
  'jsr:@skmtc/gen-tanstack-query-fetch-zod@0.2.37'
]

const CORE_SPECIFIERS = ['@skmtc/core', 'jsr:@skmtc/core@0.58.1', 'jsr:@skmtc/core@^0.58.1']

/** The functions that work out names and paths. A function counts by its name. */
const TRACKED = [
  'toModelContentSettings',
  'toIdentifierName',
  'toOperationContentSettings',
  'toRefParts',
  'normalizeWorkspacePath',
  'toExportPath',
  'camelCase'
]

const ANY_TRACKED = 'name and path work (any of the above)'
const GARBAGE_COLLECTOR = '(garbage collector)'
const SAMPLING_MICROSECONDS = 250

const ENGINES = [
  { id: 'default', title: 'V8 as it ships', flags: [] },
  {
    id: 'no-inlining',
    title: 'Inlining off (`--no-turbo-inlining --no-maglev-inlining`)',
    flags: ['--v8-flags=--no-turbo-inlining,--no-maglev-inlining']
  }
]

const workerArgs = v.object({
  specPath: v.string(),
  settingsPath: v.optional(v.string()),
  resultPath: v.string(),
  profilePath: v.optional(v.string())
})

const profileShares = v.object({
  sampledMilliseconds: v.number(),
  shares: v.record(v.string(), v.number()),
  sources: v.record(v.string(), v.array(v.string()))
})

const workerResult = v.object({
  firstMilliseconds: v.number(),
  warmMilliseconds: v.number(),
  statuses: v.record(v.string(), v.number()),
  /** Where each subject that threw is in the manifest's results. */
  failed: v.array(v.string()),
  /** `<sha256> <bytes> <path>` for each generated file, in path order. */
  files: v.array(v.string()),
  bytes: v.number(),
  profile: v.optional(profileShares)
})

type WorkerResult = v.InferOutput<typeof workerResult>
type ProfileShares = v.InferOutput<typeof profileShares>

// ---------------------------------------------------------------------------
// The measured process
// ---------------------------------------------------------------------------

type CpuProfile = {
  nodes: { id: number; callFrame: { functionName: string; url: string }; children?: number[] }[]
  samples?: number[]
  timeDeltas?: number[]
}

/**
 * The share of the run's sampled time in each tracked function. Idle time is
 * not the run's, and nor is the time the profiler takes to start and stop,
 * which its first and last samples hold.
 */
const toShares = ({ nodes, samples = [], timeDeltas = [] }: CpuProfile): ProfileShares => {
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const parentById = new Map(
    nodes.flatMap(node => (node.children ?? []).map((child): [number, number] => [child, node.id]))
  )
  const namesById = new Map<number, Set<string>>()

  /** The tracked functions on the stack of a node. */
  const toNames = (id: number): Set<string> => {
    const known = namesById.get(id)

    if (known) return known

    const parent = parentById.get(id)
    const name = nodeById.get(id)?.callFrame.functionName ?? ''
    const above = parent === undefined ? new Set<string>() : toNames(parent)
    const names = TRACKED.includes(name) ? new Set([...above, name]) : above

    namesById.set(id, names)

    return names
  }

  const isInProfiler = (id: number): boolean => {
    const parent = parentById.get(id)

    return (
      nodeById.get(id)?.callFrame.url === 'ext:deno_node/inspector.js' ||
      (parent !== undefined && isInProfiler(parent))
    )
  }

  const runSamples = samples
    .map((id, index) => ({ id, time: Math.max(0, timeDeltas[index] ?? 0) }))
    .filter(({ id }) => nodeById.get(id)?.callFrame.functionName !== '(idle)' && !isInProfiler(id))
  const total = runSamples.reduce((sum, { time }) => sum + time, 0)

  const toShare = (matches: (id: number) => boolean): number =>
    (100 * runSamples.reduce((sum, { id, time }) => (matches(id) ? sum + time : sum), 0)) / total

  const toUrls = (name: string): string[] =>
    [
      ...new Set(
        nodes.filter(node => node.callFrame.functionName === name).map(node => node.callFrame.url)
      )
    ].sort()

  return {
    sampledMilliseconds: total / 1000,
    shares: {
      ...Object.fromEntries(
        TRACKED.map((name): [string, number] => [name, toShare(id => toNames(id).has(name))])
      ),
      [ANY_TRACKED]: toShare(id => toNames(id).size > 0),
      [GARBAGE_COLLECTOR]: toShare(
        id => nodeById.get(id)?.callFrame.functionName === GARBAGE_COLLECTOR
      )
    },
    sources: Object.fromEntries(TRACKED.map((name): [string, string[]] => [name, toUrls(name)]))
  }
}

/** Each status in the manifest's results, with the keys that lead to it. */
const toStatuses = (results: unknown, keys: string[]): { at: string; status: string }[] => {
  if (typeof results === 'string') {
    return [{ at: keys.join(':'), status: results }]
  }

  return typeof results === 'object' && results !== null
    ? Object.entries(results).flatMap(([key, value]) => toStatuses(value, [...keys, key]))
    : []
}

const toHash = async (bytes: Uint8Array<ArrayBuffer>): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('')

type ToArtifactsArgs = Parameters<typeof toArtifacts>[0]
type OasValue = Extract<ToArtifactsArgs['document'], { type: 'oas' }>['value']

/**
 * The client settings of a file. They are checked and passed on as written:
 * the output of a parse turns the `[]` of a skipped model into `{}`, which
 * skips nothing.
 */
const readSettings = async (path: string | undefined): Promise<ToArtifactsArgs['settings']> => {
  if (path === undefined) return undefined

  const settings: unknown = JSON.parse(await Deno.readTextFile(path))

  v.assert(clientSettings, settings)

  return settings
}

/**
 * Generates the document two times and measures the second run: with a CPU
 * profile when the arguments name a file for it, else by time. The entry that
 * `writeEntry` makes calls this with the generators.
 */
export const runWorker = async (
  toGeneratorConfigMap: ToArtifactsArgs['toGeneratorConfigMap']
): Promise<void> => {
  const { specPath, settingsPath, resultPath, profilePath } = v.parse(
    workerArgs,
    JSON.parse(Deno.args[0])
  )
  const text = await Deno.readTextFile(specPath)
  const settings = await readSettings(settingsPath)
  // A new object for each run, so that no run gets one an earlier run saw.
  const parseDocument = (): OasValue => JSON.parse(text)

  const generate = (value: OasValue) => {
    const startedAt = performance.now()
    const output = toArtifacts({
      traceId: 'profile-run',
      spanId: 'profile-run',
      document: { type: 'oas', value },
      settings,
      stackTrail: new StackTrail(['profile-run']),
      toGeneratorConfigMap,
      startAt: Date.now(),
      silent: true
    })

    return { output, milliseconds: performance.now() - startedAt }
  }

  const firstMilliseconds = generate(parseDocument()).milliseconds
  const document = parseDocument()

  const profiled = async (path: string) => {
    const session = new Session()

    session.connect()
    await session.post('Profiler.enable')
    await session.post('Profiler.setSamplingInterval', { interval: SAMPLING_MICROSECONDS })
    await session.post('Profiler.start')
    const run = generate(document)
    const { profile } = await session.post('Profiler.stop')
    session.disconnect()
    await Deno.writeTextFile(path, JSON.stringify(profile))

    return { ...run, profile: toShares(profile) }
  }

  const warm =
    profilePath === undefined
      ? { ...generate(document), profile: undefined }
      : await profiled(profilePath)

  const files = await Promise.all(
    Object.entries(warm.output.artifacts)
      .sort(([first], [second]) => (first < second ? -1 : 1))
      .map(async ([path, content]) => {
        const bytes = new TextEncoder().encode(content)

        return { line: `${await toHash(bytes)} ${bytes.length} ${path}`, bytes: bytes.length }
      })
  )

  const statuses = toStatuses(warm.output.manifest.results, [])

  const result: WorkerResult = {
    firstMilliseconds,
    warmMilliseconds: warm.milliseconds,
    statuses: Object.fromEntries(
      [...Map.groupBy(statuses, ({ status }) => status)].map(([status, found]) => [
        status,
        found.length
      ])
    ),
    failed: statuses.filter(({ status }) => status === 'error').map(({ at }) => at),
    files: files.map(({ line }) => line),
    bytes: files.reduce((sum, { bytes }) => sum + bytes, 0),
    profile: warm.profile
  }

  await Deno.writeTextFile(resultPath, JSON.stringify(result))
}

// ---------------------------------------------------------------------------
// The process that starts the measured ones and reports
// ---------------------------------------------------------------------------

type Core = {
  label: string
  /** The directory the core was copied from. */
  directory: string
  version: string
  /** The temporary directory with the entry, the config and the copy of core. */
  entryDirectory: string
  entry: string
  config: string
}

const runDeno = async (args: string[]): Promise<string> => {
  const { success, stdout } = await new Deno.Command(Deno.execPath(), {
    args,
    stdout: 'piped',
    stderr: 'inherit'
  }).output()

  if (!success) {
    throw new Error(`deno ${args.join(' ')} failed`)
  }

  return new TextDecoder().decode(stdout)
}

const importMap = v.record(v.string(), v.string())
const coreConfig = v.object({ version: v.string(), imports: importMap })
const workspaceConfig = v.object({ imports: importMap })

const moduleGraph = v.object({
  modules: v.array(v.object({ specifier: v.string(), error: v.optional(v.string()) }))
})

/**
 * Throws unless the graph of the entry holds the copy of core and no other, one
 * version of each other package of Skmtc, and no local file but its own.
 */
const checkOneCore = async ({ entryDirectory, entry, config }: Core): Promise<void> => {
  const output = await runDeno(['info', '--no-lock', '--config', config, '--json', entry])
  const { modules } = v.parse(moduleGraph, JSON.parse(output))
  const broken = modules.filter(({ error }) => error !== undefined)

  if (broken.length > 0) {
    throw new Error(`Modules did not load: ${broken.map(({ error }) => error).join('; ')}`)
  }

  const specifiers = modules.map(({ specifier }) => specifier)
  const published = specifiers.filter(specifier =>
    specifier.startsWith('https://jsr.io/@skmtc/core/')
  )

  if (published.length > 0) {
    throw new Error(
      `A second core is in the module graph: ${published[0]}. Add its specifier to CORE_SPECIFIERS.`
    )
  }

  if (!specifiers.includes(toFileUrl(join(entryDirectory, 'core', 'mod.ts')).href)) {
    throw new Error(`The core in ${entryDirectory} is not in the module graph.`)
  }

  const entryRoot = toFileUrl(`${entryDirectory}/`).href
  const foreign = specifiers.filter(
    specifier =>
      specifier.startsWith('file:') &&
      !specifier.startsWith(entryRoot) &&
      specifier !== import.meta.url
  )

  if (foreign.length > 0) {
    throw new Error(`A local module is in the module graph: ${foreign[0]}`)
  }

  const packages = new Set(
    specifiers.flatMap(
      specifier => specifier.match(/^https:\/\/jsr\.io\/@skmtc\/[^/]+\/[^/]+\//) ?? []
    )
  )
  const names = [...packages].map(url => url.split('/')[4])
  const doubled = names.filter((name, index) => names.indexOf(name) !== index)

  if (doubled.length > 0) {
    throw new Error(`Two versions are in the module graph of: ${doubled.join(', ')}`)
  }
}

type WriteEntryArgs = { label: string; directory: string; workDirectory: string }

/**
 * Copies one core to the work directory and writes the config and the entry
 * module of the processes that measure it.
 */
const writeEntry = async ({ label, directory, workDirectory }: WriteEntryArgs): Promise<Core> => {
  const source = await Deno.realPath(directory)
  const entryDirectory = join(await Deno.realPath(workDirectory), label)
  const path = join(entryDirectory, 'core')

  await Deno.mkdir(entryDirectory)
  await copy(source, path)

  const { version, imports } = v.parse(
    coreConfig,
    JSON.parse(await Deno.readTextFile(join(path, 'deno.json')))
  )
  // Core takes some imports from the workspace. A copy of core has none, so
  // each core gets them from the workspace of this script.
  const workspace = v.parse(
    workspaceConfig,
    JSON.parse(await Deno.readTextFile(new URL('../deno.json', import.meta.url)))
  )
  const root = toFileUrl(`${path}/`).href
  const mod = toFileUrl(join(path, 'mod.ts')).href
  const config = join(entryDirectory, 'deno.json')
  const entry = join(entryDirectory, 'entry.ts')
  const names = GENERATORS.map((_, index) => `generator${index}`)

  await Deno.writeTextFile(
    config,
    JSON.stringify({
      imports: {
        ...workspace.imports,
        ...Object.fromEntries(
          Object.entries(imports).map(([name, target]) => [
            name,
            target.startsWith('./') ? new URL(target, root).href : target
          ])
        ),
        ...Object.fromEntries(CORE_SPECIFIERS.map(specifier => [specifier, mod]))
      },
      nodeModulesDir: 'none',
      minimumDependencyAge: '0'
    })
  )
  await Deno.writeTextFile(
    entry,
    [
      ...GENERATORS.map((specifier, index) => `import ${names[index]} from '${specifier}'`),
      `import { runWorker } from '${import.meta.url}'`,
      '',
      `await runWorker(() => Object.fromEntries([${names}].map(entry => [entry.id, entry])))`,
      ''
    ].join('\n')
  )

  return { label, directory: source, version, entryDirectory, entry, config }
}

type MeasureArgs = {
  core: Core
  specPath: string
  settingsPath: string | undefined
  flags: string[]
  profilePath?: string
}

const measure = async ({
  core,
  specPath,
  settingsPath,
  flags,
  profilePath
}: MeasureArgs): Promise<WorkerResult> => {
  const resultPath = await Deno.makeTempFile({ suffix: '.json' })

  try {
    await runDeno([
      'run',
      '--no-lock',
      '--allow-all',
      '--config',
      core.config,
      ...flags,
      core.entry,
      JSON.stringify({ specPath, settingsPath, resultPath, profilePath })
    ])

    return v.parse(workerResult, JSON.parse(await Deno.readTextFile(resultPath)))
  } finally {
    await Deno.remove(resultPath)
  }
}

const toMedian = (values: number[]): number => {
  const sorted = values.toSorted((first, second) => first - second)
  const middle = Math.floor(sorted.length / 2)

  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const toWhole = (value: number): string =>
  value.toLocaleString('en-US', { maximumFractionDigits: 0 })

const toTable = (header: string[], rows: string[][]): string =>
  [header, header.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n')

type Run = { core: Core; result: WorkerResult }

const toOutputReport = async (cores: Core[], runs: Run[]): Promise<string> => {
  const outputs = cores.map(core => {
    const results = runs.filter(run => run.core === core).map(({ result }) => result)
    const [first] = results
    const digests = new Set(results.map(({ files }) => files.join('\n')))

    return { core, first, results, isStable: digests.size === 1 }
  })
  const rows = await Promise.all(
    outputs.map(async ({ core, first, results, isStable }) => [
      core.label,
      toWhole(first.files.length),
      toWhole(first.bytes),
      `\`${await toHash(new TextEncoder().encode(first.files.join('\n')))}\``,
      isStable ? `same in all ${results.length}` : '**differs between processes**',
      Object.entries(first.statuses)
        .map(([status, count]) => `${status} ${toWhole(count)}`)
        .join(', ')
    ])
  )
  const table = toTable(
    ['core', 'files', 'bytes', 'SHA-256 of the file digests', 'processes', 'results'],
    rows
  )
  // One paragraph for the cores whose runs failed on the same subjects.
  const failures = [
    ...Map.groupBy(
      outputs.filter(({ first }) => first.failed.length > 0),
      ({ first }) => first.failed.map(at => `- \`${at}\``).join('\n')
    )
  ].map(([subjects, group]) =>
    [
      `**The run failed on ${group.map(({ core }) => core.label).join(' and ')}**: these ` +
        'subjects threw, so `toArtifacts` gave no files. The shares and times are of a run ' +
        'with no render.',
      subjects
    ].join('\n\n')
  )

  if (outputs.length === 1) return [table, ...failures].join('\n\n')

  const [before, after] = outputs.map(({ first }) => new Set(first.files))
  const unequalPaths = new Set(
    [...before.symmetricDifference(after)].map(line => line.split(' ').slice(2).join(' '))
  )
  const isSame = unequalPaths.size === 0 && outputs.every(({ isStable }) => isStable)
  const verdict = !isSame
    ? `Same files and same bytes for both: **no** (${toWhole(unequalPaths.size)} files differ).`
    : before.size === 0
      ? 'No files to compare: neither run gave one.'
      : `Same files and same bytes for both: yes (${toWhole(before.size)} files compared).`

  return [table, verdict, ...failures].join('\n\n')
}

const toProfileReport = (cores: Core[], runs: Run[]): string => {
  const profilesOf = (core: Core): ProfileShares[] =>
    runs
      .filter(run => run.core === core)
      .flatMap(({ result }) => (result.profile === undefined ? [] : [result.profile]))

  const toCell = (values: number[], format: (value: number) => string): string =>
    `${format(toMedian(values))} (${values.map(format).join(', ')})`

  const toPercent = (value: number): string => `${value.toFixed(1)}%`

  return toTable(
    ['function', ...cores.map(({ label }) => `${label}: median (each process)`)],
    [
      ...[...TRACKED, ANY_TRACKED, GARBAGE_COLLECTOR].map(name => [
        TRACKED.includes(name) ? `\`${name}\`` : name,
        ...cores.map(core =>
          toCell(
            profilesOf(core).map(({ shares }) => shares[name]),
            toPercent
          )
        )
      ]),
      [
        'sampled time of the run, ms',
        ...cores.map(core =>
          toCell(
            profilesOf(core).map(({ sampledMilliseconds }) => sampledMilliseconds),
            toWhole
          )
        )
      ]
    ]
  )
}

const toTimeReport = (cores: Core[], runs: Run[]): string => {
  const timesOf = (core: Core, key: 'warmMilliseconds' | 'firstMilliseconds'): number[] =>
    runs.filter(run => run.core === core).map(({ result }) => result[key])

  return toTable(
    ['generate time, ms', ...cores.map(({ label }) => label)],
    [
      [
        'second (warm) run, median',
        ...cores.map(core => toWhole(toMedian(timesOf(core, 'warmMilliseconds'))))
      ],
      [
        'second (warm) run, each process',
        ...cores.map(core => timesOf(core, 'warmMilliseconds').map(toWhole).join(' · '))
      ],
      [
        'first run, median',
        ...cores.map(core => toWhole(toMedian(timesOf(core, 'firstMilliseconds'))))
      ],
      [
        'first run, each process',
        ...cores.map(core => timesOf(core, 'firstMilliseconds').map(toWhole).join(' · '))
      ]
    ]
  )
}

const documentShape = v.object({ paths: v.record(v.string(), v.record(v.string(), v.unknown())) })

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query']

type MeasureSpecArgs = {
  specPath: string
  settingsPath: string | undefined
  cores: Core[]
  profiles: number
  times: number
  outDirectory: string
}

/** Runs every process for one document, the cores in turn, and reports on them. */
const measureSpec = async (args: MeasureSpecArgs) => {
  const { specPath, settingsPath, cores, profiles, times, outDirectory } = args
  const name = basename(specPath, '.json')
  const text = await Deno.readTextFile(specPath)
  const { paths } = v.parse(documentShape, JSON.parse(text))
  const operations = Object.values(paths).flatMap(item =>
    Object.keys(item).filter(key => METHODS.includes(key))
  ).length
  const loadBefore = Deno.loadavg()[0]

  /** `count` rounds of one process for each core, one process at a time. */
  const runRounds = async (
    count: number,
    toArgs: (core: Core, round: number) => MeasureArgs,
    title: string
  ): Promise<Run[]> => {
    const turns = Array.from({ length: count }, (_, round) =>
      cores.map(core => ({ core, round }))
    ).flat()
    const runs: Run[] = []

    for (const { core, round } of turns) {
      console.error(`${name}: ${title}, ${core.label}, process ${round + 1} of ${count}`)
      runs.push({ core, result: await measure(toArgs(core, round)) })
    }

    return runs
  }

  const profileRuns: { title: string; runs: Run[] }[] = []

  for (const { id, title, flags } of ENGINES) {
    const runs = await runRounds(
      profiles,
      (core, round) => ({
        core,
        specPath,
        settingsPath,
        flags,
        profilePath: join(outDirectory, `${name}.${core.label}.${id}.${round + 1}.cpuprofile`)
      }),
      `profile (${id})`
    )

    profileRuns.push({ title, runs })
  }

  const timeRuns = await runRounds(
    times,
    core => ({ core, specPath, settingsPath, flags: [] }),
    'time'
  )
  const allRuns = [...profileRuns.flatMap(({ runs }) => runs), ...timeRuns]

  await Promise.all(
    cores.map(async core => {
      const first = allRuns.find(run => run.core === core)

      if (first) {
        await Deno.writeTextFile(
          join(outDirectory, `${name}.${core.label}.digests.txt`),
          `${first.result.files.join('\n')}\n`
        )
      }
    })
  )

  const report = [
    `## ${name}`,
    `${(new TextEncoder().encode(text).length / 1e6).toFixed(1)} MB of JSON, ` +
      `${toWhole(operations)} operations. Load average ${loadBefore.toFixed(1)} before, ` +
      `${Deno.loadavg()[0].toFixed(1)} after.`,
    ...(profiles > 0
      ? profileRuns.flatMap(({ title, runs }) => [
          `### Share of a warm run (CPU profile): ${title}`,
          toProfileReport(cores, runs)
        ])
      : []),
    ...(times > 0
      ? [
          `### Generate time, ${times} processes for each core, in turn`,
          toTimeReport(cores, timeRuns)
        ]
      : []),
    '### Output',
    await toOutputReport(cores, allRuns)
  ].join('\n\n')

  const raw = {
    name,
    profiles: profileRuns.flatMap(({ title, runs }) =>
      runs.map(({ core, result }) => ({ engine: title, core: core.label, profile: result.profile }))
    ),
    times: timeRuns.map(({ core, result }) => ({
      core: core.label,
      firstMilliseconds: result.firstMilliseconds,
      warmMilliseconds: result.warmMilliseconds
    }))
  }

  return { report, raw }
}

const toCount = (option: string, value: string): number => {
  const count = Number(value)

  if (!Number.isInteger(count) || count < 0) {
    throw new Error(`--${option} takes a whole number, not '${value}'`)
  }

  return count
}

const main = async (): Promise<void> => {
  const { values, positionals } = parseArgs({
    args: Deno.args,
    allowPositionals: true,
    options: {
      core: { type: 'string' },
      change: { type: 'string' },
      profiles: { type: 'string', default: '3' },
      times: { type: 'string', default: '9' },
      settings: { type: 'string' },
      out: { type: 'string' }
    }
  })
  const settingsPath = values.settings === undefined ? undefined : resolve(values.settings)
  const profiles = toCount('profiles', values.profiles)
  const times = toCount('times', values.times)

  if (positionals.length === 0 || profiles + times === 0) {
    throw new Error('Usage: deno run -A scripts/profile-run.ts <spec.json>... (see the header)')
  }

  const outDirectory = resolve(
    values.out ?? (await Deno.makeTempDir({ prefix: 'skmtc-profile-run-' }))
  )
  const workDirectory = await Deno.makeTempDir({ prefix: 'skmtc-profile-run-entry-' })

  await Deno.mkdir(outDirectory, { recursive: true })

  try {
    const directories = [
      {
        label: values.change === undefined ? 'core' : 'main',
        directory: values.core ?? join(import.meta.dirname ?? '.', '..', 'core')
      },
      ...(values.change === undefined ? [] : [{ label: 'change', directory: values.change }])
    ]
    const cores = await Promise.all(
      directories.map(({ label, directory }) => writeEntry({ label, directory, workDirectory }))
    )

    for (const core of cores) {
      await checkOneCore(core)
    }

    const header = [
      `Deno ${Deno.version.deno}, V8 ${Deno.version.v8}, ${Deno.build.target}, ` +
        `${navigator.hardwareConcurrency} CPUs. Generators: ` +
        `${GENERATORS.map(specifier => `\`${specifier.replace('jsr:', '')}\``).join(', ')}.`,
      ...cores.map(
        ({ label, version, directory }) => `- ${label}: core ${version} at \`${directory}\``
      ),
      'The module graph of each holds that core and no other.',
      ...(settingsPath === undefined
        ? []
        : [`Client settings: \`${await Deno.readTextFile(settingsPath)}\``])
    ].join('\n')
    const sections: string[] = [header]
    const results: unknown[] = []

    for (const specPath of positionals) {
      const { report, raw } = await measureSpec({
        specPath: resolve(specPath),
        settingsPath,
        cores,
        profiles,
        times,
        outDirectory
      })

      sections.push(report)
      results.push(raw)

      // Written after each document, so a later failure keeps what was measured.
      await Deno.writeTextFile(join(outDirectory, 'report.md'), `${sections.join('\n\n')}\n`)
      await Deno.writeTextFile(join(outDirectory, 'results.json'), JSON.stringify(results, null, 2))
    }

    console.log(sections.join('\n\n'))
    console.error(`\nWritten to ${outDirectory}`)
  } finally {
    await Deno.remove(workDirectory, { recursive: true })
  }
}

if (import.meta.main) {
  await main()
}
