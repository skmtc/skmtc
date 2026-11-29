#!/usr/bin/env -S deno run --allow-all
/**
 * Runs the stock generators with `onArtifact` on two cores, the base's
 * (`origin/main` by default) and this checkout's, and compares what the two
 * runs give.
 *
 * Run from `deno/`:
 *
 *   deno run -A scripts/spikes/compare-on-artifact.ts compare --generators <skmtc-generators checkout> [options]
 *   deno run -A scripts/spikes/compare-on-artifact.ts heap --generators <…> --documents <a.json> --sets <a+b+c>
 *   deno run -A scripts/spikes/compare-on-artifact.ts time --generators <…> --documents <a.json> --sets <a+b+c>
 *
 * Options:
 *
 *   --generators <dir>  a git checkout of skmtc-generators; its `--generators-ref` (default `origin/main`) is used
 *   --base <ref>        the commit of this repository whose core is the base (default `origin/main`)
 *   --work <dir>        where the copies and the outputs go (default: a new temporary directory)
 *   --documents <a,b>   the documents (default: every one in `core/_schemas`, and `--specs`' sentry,
 *                       github, cloudflare and Microsoft Graph documents)
 *   --specs <dir>       the directory of the public documents, needed when `--documents` is left out:
 *                       `sentry.json`, `github.json`, `cloudflare.json` and `msgraph/openapi.json` in it
 *   --sets <a,b+c>      what runs: a generator alone, or a stack joined by `+` (default: each stock
 *                       generator alone and the stacks below)
 *   --repeat <n>        `time`: runs for each side, alternated (default 3)
 *   --input <kind>      how the branch side gives the document to core: `parsed` (the parsed JSON or
 *                       YAML, the default), `frozen` (deep-frozen) or `copies` (a new copy of each entry
 *                       of `paths`, `webhooks` and `components.*` on each read, as a host that reads
 *                       on demand)
 *   --base-input <kind> the same for the base side (default `parsed`)
 *
 * `compare` writes, for each document and set, one line for each event of
 * the run in the order it happens: each parse issue (level, type, location,
 * message), each subject the file plan finishes with the files it held and
 * the files it released, each file the sink gets with the SHA-256 of its
 * bytes, and the hash of the manifest's results, files and enrichment
 * warnings. The two sides are the same when every line is. It prints one
 * line for each pair, and the counts: files that differ, are missing on the
 * branch, or are extra on it.
 *
 * `heap` finds the smallest `--max-old-space-size` (in MB, to 4 MB) that each
 * side completes the run in, with a sink that keeps nothing, as
 * skmtc/skmtc#477 measured it. `time` prints the milliseconds of
 * `toArtifacts` for each run in a fresh process. `--input` and `--base-input`
 * apply in every mode, and both default to parsed JSON.
 *
 * How the stock generators run on a local core: the generators pin
 * `@skmtc/core` and the lang packages from JSR, so a plain copy compares JSR
 * with JSR. Each side is a `git archive` copy of skmtc-generators whose
 * `deno.json` `links` to one core workspace (a `git archive` of the base's
 * `deno/`, or this checkout's `deno/`), and whose `@skmtc/*` pins name the
 * linked versions. Every `@skmtc/*` package then resolves to that workspace,
 * transitively, so one copy of core runs.
 */
import { join, resolve, dirname, fromFileUrl, basename } from '@std/path'
import { walk } from '@std/fs'

/** The mode, and each `--name value` option. */
const parseArgs = (args: string[]) => {
  const [mode, ...rest] = args
  const options: Record<string, string | undefined> = {}

  rest.forEach((arg, index) => {
    const value = rest[index + 1]

    if (arg.startsWith('--')) {
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`Give a value for ${arg}`)
      }

      options[arg.slice(2)] = value
    }
  })

  return { mode, options }
}

const repositoryDeno = resolve(dirname(fromFileUrl(import.meta.url)), '..', '..')

/** The stacks, each joined by `+`. */
const stacks = [
  'gen-typescript+gen-zod+gen-tanstack-query-fetch-zod',
  'gen-typescript+gen-zod',
  'gen-typescript+gen-zod+gen-msw',
  'gen-typescript+gen-zod+gen-tanstack-query-supabase-zod',
  'gen-typescript+gen-zod+gen-shadcn-form+gen-shadcn-table+gen-shadcn-select',
  // gen-valibot and gen-arktype register the same files, so the two in one stack give no file.
  'gen-typescript+gen-valibot',
  'gen-kotlin-jackson+gen-kotlin-spring'
]

/** The runner each side runs in a fresh process, from its copy of the generators. */
const runner = `
import { parse as parseYaml } from 'jsr:@std/yaml@^1.0.0'
import { StackTrail, toArtifacts } from '@skmtc/core'
import { createHash } from 'node:crypto'

const [mode, coreDirectory, documentPath, setList, outPath, input] = Deno.args
const entries = await Promise.all(setList.split('+').map(async name => (await import(\`../\${name}/mod.ts\`)).default))
const text = await Deno.readTextFile(documentPath)
const parsed = documentPath.endsWith('.json') ? JSON.parse(text) : parseYaml(text)

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value)
const toDeepFrozen = value => {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(toDeepFrozen)
    Object.freeze(value)
  }

  return value
}
// A host that reads the document on demand: a new copy of an entry each time one is read.
const toCopyOnRead = container =>
  new Proxy(container, {
    get: (target, key) => {
      const value = Reflect.get(target, key)

      return typeof key === 'string' && isObject(value) ? structuredClone(value) : value
    }
  })
const toCopiesDocument = document => ({
  ...document,
  ...(isObject(document.paths) ? { paths: toCopyOnRead(document.paths) } : {}),
  ...(isObject(document.webhooks) ? { webhooks: toCopyOnRead(document.webhooks) } : {}),
  ...(isObject(document.components)
    ? {
        components: Object.fromEntries(
          Object.entries(document.components).map(([key, bucket]) => [key, isObject(bucket) ? toCopyOnRead(bucket) : bucket])
        )
      }
    : {})
})
const value = input === 'frozen' ? toDeepFrozen(parsed) : input === 'copies' ? toCopiesDocument(parsed) : parsed
const lines = []
const toHash = content => createHash('sha256').update(content).digest('hex')

if (mode === 'compare') {
  const { FilePlan } = await import(\`file://\${coreDirectory}/core/context/FilePlan.ts\`)
  const finish = FilePlan.prototype.finish

  FilePlan.prototype.finish = function (subject) {
    const held = this.filesOf(subject)
    const released = finish.call(this, subject)

    lines.push(\`finish \${subject.type} \${subject.label} holds \${held.join(',')} releases \${released.join(',')}\`)

    return released
  }
}

// The Kotlin generators need a base package.
const enrichments = Object.fromEntries(
  entries.filter(({ id }) => id.includes('kotlin')).map(({ id }) => [id, { _generator: { basePackage: 'com.example.api' } }])
)

let files = 0
const started = performance.now()

const result = toArtifacts({
  traceId: 'compare',
  spanId: 'compare',
  document: { type: 'oas', value },
  settings: { enrichments },
  stackTrail: new StackTrail(['compare']),
  toGeneratorConfigMap: () => Object.fromEntries(entries.map(entry => [entry.id, entry])),
  startAt: Date.now(),
  silent: true,
  onArtifact: (path, content) => {
    files += 1

    if (mode === 'compare') {
      lines.push(\`file \${path} \${toHash(content)}\`)
    }
  }
})

const milliseconds = Math.round(performance.now() - started)
const failed = result.manifest.parseIssues.some(({ type }) => type === 'RUN_FAILED')

if (mode === 'compare') {
  const issues = result.manifest.parseIssues.map(({ level, type, location, message }) =>
    \`issue \${JSON.stringify({ level, type, location, message })}\`
  )
  const manifest = toHash(JSON.stringify({
    results: result.manifest.results,
    files: result.manifest.files,
    warnings: result.manifest.enrichmentWarnings
  }))

  await Deno.writeTextFile(outPath, [...issues, ...lines, \`manifest \${manifest}\`, ''].join('\\n'))
}

console.log(JSON.stringify({ milliseconds, files, failed }))
`

/** How a side gives the document to core: as parsed, deep-frozen, or a new copy of each entry on each read. */
type Input = 'parsed' | 'frozen' | 'copies'

const isInput = (value: string): value is Input => value === 'parsed' || value === 'frozen' || value === 'copies'

type Side = { name: 'base' | 'branch'; core: string; generators: string; input: Input }

const run = async (command: string, args: string[], cwd?: string) => {
  const output = await new Deno.Command(command, { args, cwd, stdout: 'piped', stderr: 'piped' }).output()

  return {
    success: output.success,
    stdout: new TextDecoder().decode(output.stdout),
    stderr: new TextDecoder().decode(output.stderr)
  }
}

const must = async (command: string, args: string[], cwd?: string) => {
  const result = await run(command, args, cwd)

  if (!result.success) {
    throw new Error(`${command} ${args.join(' ')} failed:\n${result.stderr}`)
  }

  return result.stdout
}

/** A `git archive` of `ref`'s `path` (or the whole tree) in `into`. */
const archive = async (repository: string, ref: string, into: string, path?: string) => {
  await Deno.mkdir(into, { recursive: true })
  const tar = join(into, '..', `${basename(into)}.tar`)

  await must('git', ['-C', repository, 'archive', '--format=tar', '-o', tar, ref, ...(path ? [path] : [])])
  await must('tar', ['-xf', tar, '-C', into])
  await Deno.remove(tar)
}

/** By package name, the version of each member of the core workspace at `workspace`. */
const toWorkspaceVersions = async (workspace: string): Promise<Map<string, string>> => {
  const versions = new Map<string, string>()

  for await (const entry of Deno.readDir(workspace)) {
    const config = join(workspace, entry.name, 'deno.json')

    try {
      const { name, version } = JSON.parse(await Deno.readTextFile(config))

      if (typeof name === 'string' && typeof version === 'string') {
        versions.set(name, version)
      }
    } catch {
      // Not a member.
    }
  }

  return versions
}

/**
 * A copy of the generators that links to the core workspace `core`, with each
 * `jsr:@skmtc/<member>@…` pin set to the linked version.
 */
const prepareGenerators = async (side: Side, generatorsRepository: string, generatorsRef: string) => {
  await archive(generatorsRepository, generatorsRef, side.generators)

  const versions = await toWorkspaceVersions(side.core)
  const pin = /jsr:(@skmtc\/[a-z-]+)@[^"]+"/g

  for await (const entry of walk(side.generators, { exts: ['.json'], match: [/deno\.json$/] })) {
    const text = await Deno.readTextFile(entry.path)
    const pinned = text.replaceAll(pin, (whole, name: string) => {
      const version = versions.get(name)

      return version === undefined ? whole : `jsr:${name}@${version}"`
    })
    const config = JSON.parse(pinned)

    if (entry.path === join(side.generators, 'deno.json')) {
      config.links = [side.core]
    }

    await Deno.writeTextFile(entry.path, `${JSON.stringify(config, null, 2)}\n`)
  }

  await Deno.mkdir(join(side.generators, '_compare'), { recursive: true })
  await Deno.writeTextFile(join(side.generators, '_compare', 'run.ts'), runner)
}

type RunResult = { milliseconds: number; files: number; failed: boolean } | undefined

const runSide = async (side: Side, mode: string, document: string, set: string, out: string, heapMb?: number) => {
  const result = await run(
    'deno',
    [
      'run',
      '--no-lock',
      '--config',
      'deno.json',
      '--allow-all',
      ...(heapMb === undefined ? [] : [`--v8-flags=--max-old-space-size=${heapMb}`]),
      '_compare/run.ts',
      mode,
      side.core,
      document,
      set,
      out,
      side.input
    ],
    side.generators
  )
  const last = result.stdout.trim().split('\n').at(-1)

  if (!result.success || last === undefined || !last.startsWith('{')) {
    // In `heap` a run that fails is a probe below the smallest heap: nothing to keep.
    if (mode === 'compare') {
      await Deno.writeTextFile(`${out}.err`, result.stderr)
    }

    return undefined
  }

  const parsed: RunResult = JSON.parse(last)

  return parsed
}

/**
 * `bothThrew` and `oneThrew` count pairs whose process gave no output, which
 * are not compared. `bothRunsFailed` counts compared pairs whose run failed
 * (`RUN_FAILED`) on both sides: such a run gives no file after its first
 * failing subject, so only the files before it are compared. `failedSets`
 * names those pairs. `noFiles` counts compared pairs that gave no file on
 * either side, which compare no file, and `noFileSets` names them.
 */
type Counts = {
  pairs: number
  compared: number
  same: number
  different: number
  bothThrew: number
  oneThrew: number
  bothRunsFailed: number
  failedSets: string[]
  noFiles: number
  noFileSets: string[]
  files: number
  differing: number
  missing: number
  extra: number
}

/** By path, the hash of each file the sink got. A path has no space in it. */
const toFiles = (lines: string[]) =>
  new Map(
    lines.flatMap(line => {
      const [kind, path, hash] = line.split(' ')

      return kind === 'file' && path !== undefined && hash !== undefined ? [[path, hash]] : []
    })
  )

const compare = async (sides: [Side, Side], documents: string[], sets: string[], work: string) => {
  const counts: Counts = {
    pairs: 0,
    compared: 0,
    same: 0,
    different: 0,
    bothThrew: 0,
    oneThrew: 0,
    bothRunsFailed: 0,
    failedSets: [],
    noFiles: 0,
    noFileSets: [],
    files: 0,
    differing: 0,
    missing: 0,
    extra: 0
  }
  const outputs = join(work, 'compare')

  await Deno.mkdir(outputs, { recursive: true })

  for (const document of documents) {
    for (const set of sets) {
      counts.pairs += 1

      // With the folder: `core/_schemas` and the public documents both have a `cloudflare.json`.
      const name = `${set}--${basename(dirname(document))}-${basename(document)}`
      const [base, branch] = sides
      const baseOut = join(outputs, `${name}.base`)
      const branchOut = join(outputs, `${name}.branch`)
      const baseResult = await runSide(base, 'compare', document, set, baseOut)
      const branchResult = await runSide(branch, 'compare', document, set, branchOut)

      if (baseResult === undefined || branchResult === undefined) {
        const verdict = baseResult === branchResult ? 'BOTH-THREW' : 'ONE-SIDE-THREW'
        counts[baseResult === branchResult ? 'bothThrew' : 'oneThrew'] += 1
        console.log(`${verdict} ${name}`)
        continue
      }

      const baseLines = (await Deno.readTextFile(baseOut)).split('\n')
      const branchLines = (await Deno.readTextFile(branchOut)).split('\n')
      const baseFiles = toFiles(baseLines)
      const branchFiles = toFiles(branchLines)
      const differing = [...baseFiles].filter(([path, hash]) => branchFiles.has(path) && branchFiles.get(path) !== hash)
      const missing = [...baseFiles.keys()].filter(path => !branchFiles.has(path))
      const extra = [...branchFiles.keys()].filter(path => !baseFiles.has(path))
      const firstDifference = baseLines.findIndex((line, index) => line !== branchLines[index])
      const same = firstDifference === -1 && baseLines.length === branchLines.length

      counts.compared += 1
      counts.files += baseFiles.size
      counts.differing += differing.length
      counts.missing += missing.length
      counts.extra += extra.length
      counts[same ? 'same' : 'different'] += 1

      if (baseResult.failed && branchResult.failed) {
        counts.bothRunsFailed += 1
        counts.failedSets.push(name)
      }

      const noFiles = baseFiles.size === 0 && branchFiles.size === 0

      if (noFiles) {
        counts.noFiles += 1
        counts.noFileSets.push(name)
      }

      console.log(
        `${same ? 'SAME' : 'DIFFERENT'} ${name} files=${baseFiles.size} failed=${baseResult.failed}/${branchResult.failed}` +
          (noFiles ? ' NO-FILES' : '') +
          (same ? '' : ` first difference at line ${firstDifference + 1}: ${baseLines[firstDifference]} | ${branchLines[firstDifference]}`)
      )
    }
  }

  console.log(JSON.stringify(counts))
}

/** The smallest heap, to 4 MB, between `low` (fails or untried) and `high` (completes). */
const toSmallestHeap = async (side: Side, document: string, set: string, low: number, high: number) => {
  const completes = async (heapMb: number) => (await runSide(side, 'heap', document, set, '/dev/null', heapMb)) !== undefined

  if (!(await completes(high))) {
    return undefined
  }

  let [failing, passing] = [low, high]

  while (passing - failing > 4) {
    const middle = Math.floor((failing + passing) / 2)

    if (await completes(middle)) {
      passing = middle
    } else {
      failing = middle
    }
  }

  return passing
}

const main = async () => {
  const { mode, options: args } = parseArgs(Deno.args)

  if (mode !== 'compare' && mode !== 'heap' && mode !== 'time') {
    throw new Error('Give a mode: compare, heap or time')
  }

  if (args.generators === undefined) {
    throw new Error('Give --generators, a git checkout of skmtc-generators')
  }

  // Each path is made absolute: the runner reads documents from inside a copy of the generators.
  const work = args.work === undefined ? await Deno.makeTempDir({ prefix: 'compare-on-artifact-' }) : resolve(args.work)
  const repository = resolve(repositoryDeno, '..')
  const specs = args.specs === undefined ? undefined : resolve(args.specs)
  const baseRef = args.base ?? 'origin/main'
  const baseRoot = join(work, 'base')

  const [baseInput, branchInput] = [args['base-input'] ?? 'parsed', args.input ?? 'parsed']

  if (!isInput(baseInput) || !isInput(branchInput)) {
    throw new Error('Give --input and --base-input as parsed, frozen or copies')
  }

  await archive(repository, baseRef, baseRoot, 'deno')

  const sides: [Side, Side] = [
    { name: 'base', core: join(baseRoot, 'deno'), generators: join(work, 'generators-base'), input: baseInput },
    { name: 'branch', core: repositoryDeno, generators: join(work, 'generators-branch'), input: branchInput }
  ]

  for (const side of sides) {
    await prepareGenerators(side, resolve(args.generators), args['generators-ref'] ?? 'origin/main')
  }

  const schemas = join(repositoryDeno, 'core', '_schemas')

  const toDefaultDocuments = () => {
    if (specs === undefined) {
      throw new Error('Give --documents, or --specs for the default documents')
    }

    return [
      ...[...Deno.readDirSync(schemas)]
        .filter(({ name }) => /\.(json|yaml)$/.test(name) && name !== 'deno.json')
        .map(({ name }) => join(schemas, name))
        .sort(),
      ...['sentry.json', 'github.json', 'cloudflare.json', 'msgraph/openapi.json'].map(name => join(specs, name))
    ]
  }

  const documents = args.documents?.split(',').map(path => resolve(path)) ?? toDefaultDocuments()
  const generators = [...Deno.readDirSync(sides[0].generators)].filter(({ name }) => name.startsWith('gen-')).map(({ name }) => name).sort()
  const sets = args.sets?.split(',') ?? [...generators, ...stacks]

  console.log(`work ${work}; base ${baseRef} (${await must('git', ['-C', repository, 'rev-parse', '--short', baseRef])}`.trim() + ')')

  if (mode === 'compare') {
    await compare(sides, documents, sets, work)
    return
  }

  for (const document of documents) {
    for (const set of sets) {
      if (mode === 'heap') {
        const [low, high] = [Number(args.low ?? 16), Number(args.high ?? 2048)]
        // One side at a time: two runs at once would share the machine.
        const base = await toSmallestHeap(sides[0], document, set, low, high)
        const branch = await toSmallestHeap(sides[1], document, set, low, high)

        console.log(`heap ${set} ${basename(document)}: base ${base} MB, branch ${branch} MB`)
        continue
      }

      const times: Record<string, number[]> = { base: [], branch: [] }

      for (let index = 0; index < Number(args.repeat ?? 3); index += 1) {
        for (const side of sides) {
          const result = await runSide(side, 'time', document, set, '/dev/null')
          times[side.name].push(result?.milliseconds ?? Number.NaN)
        }
      }

      console.log(`time ${set} ${basename(document)}: base ${times.base.join(', ')} ms, branch ${times.branch.join(', ')} ms`)
    }
  }
}

await main()
