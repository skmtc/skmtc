#!/usr/bin/env -S deno run --allow-read --allow-run
/**
 * Runs the `cli` tests in several `deno test` processes at a time.
 *
 * `deno test --parallel` runs the files as threads of one process. Many `cli`
 * tests change what the whole process sees, the working folder with
 * `Deno.chdir` and environment variables such as `JSR_URL` and `DENO_DIR`,
 * so one file's folder or registry leaks into another's. Separate processes
 * each have their own folder and environment, so the files can run side by
 * side as they are.
 *
 * The files go into batches, and each batch is one process that runs its
 * files in turn. The largest files get a process each, because they take
 * the longest. The rest share: starting a process and loading the modules
 * of the CLI costs more than most small files take to run, above all on
 * Windows, where a process for each file was slower than no parallel run.
 *
 * Usage:
 *   deno task test:cli
 *   deno task test:cli --jobs=2
 *   deno task test:cli --shard=1/2            (the first of two parts, for two CI jobs)
 *   deno task test:cli --coverage=coverage    (raw data, for `deno task coverage:report`)
 *   deno task test:cli cli/lib/install-headless.test.ts
 *
 * The output of a batch prints when the batch ends, so the lines of two
 * batches never mix. The batches that failed are named again at the end.
 */

import { walk } from '@std/fs'
import { fromFileUrl, relative, SEPARATOR } from '@std/path'

const TEST_FILE = /(^|[._/\\])test\.(ts|tsx|mts|js|mjs|jsx)$/

/** Whether `deno test` would run `path` as a test file. */
export const isTestFile = (path: string): boolean => TEST_FILE.test(path)

export type TestCliArgs = {
  /** How many processes run at a time. */
  jobs: number
  /** The folder `deno test --coverage` writes to, when coverage is wanted. */
  coverage: string | undefined
  /** The test files to run, in place of every test file under `cli`. */
  files: string[]
  /** Which part of the batches to run, when the run is split over several machines. */
  shard: Shard | undefined
}

/** Part `index` of `count` parts, counted from 1. */
export type Shard = { index: number; count: number }

const toShard = (arg: string): Shard => {
  const match = arg.match(/^--shard=(\d+)\/(\d+)$/)
  const shard = match ? { index: Number(match[1]), count: Number(match[2]) } : undefined

  if (!shard || shard.index < 1 || shard.index > shard.count) {
    throw new Error(`--shard takes a part and a number of parts, such as --shard=1/2, got ${arg}`)
  }

  return shard
}

/**
 * The batches of one shard. The batches are in order of size, and they are
 * dealt out and back, to parts 1, 2, 2, 1, 1, 2 for two parts, so no part
 * gets the larger batch of each round.
 */
export const toShardBatches = <Batch>(batches: readonly Batch[], { index, count }: Shard): Batch[] =>
  batches.filter((_, position) => {
    const turn = position % (2 * count)

    return (turn < count ? turn : 2 * count - 1 - turn) === index - 1
  })

/**
 * The batches this run takes: all of `whole`, or the part `shard` names. A
 * part with no batch is an error, because it would pass with no test run:
 * files named on the command line are one batch, so only part 1 of them has
 * anything.
 */
export const toRunPart = <Batch>(whole: readonly Batch[], shard: Shard | undefined): readonly Batch[] => {
  const batches = shard ? toShardBatches(whole, shard) : whole

  if (shard && batches.length === 0) {
    throw new Error(`Part ${shard.index} of ${shard.count} has no test file to run`)
  }

  return batches
}

/** The line that opens a run, with the part when the run is one part of several. */
export const toRunLine = (batches: readonly (readonly string[])[], jobs: number, shard: Shard | undefined): string =>
  `Running ${batches.flat().length} test files in ${batches.length} processes, ${jobs} at a time${shard ? ` (part ${shard.index} of ${shard.count})` : ''}`

/** The arguments of the task. `defaultJobs` is the number of processes at a time when `--jobs` is absent. */
export const parseTestCliArgs = (args: readonly string[], defaultJobs: number): TestCliArgs => {
  const options = args.filter(arg => arg.startsWith('-'))
  const jobsArgs = options.filter(arg => arg.startsWith('--jobs='))
  const coverageArgs = options.filter(arg => arg.startsWith('--coverage='))
  const shardArgs = options.filter(arg => arg.startsWith('--shard='))
  // One dash counts too: `-q` would go to `deno test` as an option with no
  // file, and that runs every test of the workspace in one process.
  const known = [...jobsArgs, ...coverageArgs, ...shardArgs]
  const unknown = options.find(arg => !known.includes(arg))

  if (unknown) {
    throw new Error(`Unknown option ${unknown}. Options: --jobs=<number>, --coverage=<folder>, --shard=<part>/<parts>`)
  }

  if (jobsArgs.length > 1 || coverageArgs.length > 1 || shardArgs.length > 1) {
    throw new Error(`An option is given more than once: ${known.join(' ')}`)
  }

  const [jobsArg] = jobsArgs
  const [coverageArg] = coverageArgs

  if (coverageArg === '--coverage=') {
    throw new Error('--coverage takes a folder, such as --coverage=coverage')
  }

  const jobs = jobsArg ? Number(jobsArg.slice('--jobs='.length)) : defaultJobs

  if (!Number.isInteger(jobs) || jobs < 1) {
    throw new Error(`--jobs takes a whole number of 1 or more, got ${jobsArg}`)
  }

  return {
    jobs,
    coverage: coverageArg?.slice('--coverage='.length),
    files: args.filter(arg => !arg.startsWith('-')),
    shard: shardArgs.length > 0 ? toShard(shardArgs[0]) : undefined
  }
}

export type TestCounts = { passed: number; failed: number; ignored: number }

// deno-lint-ignore no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g

/** The counts of the summary line of `deno test`, such as `ok | 12 passed | 0 failed | 1 ignored (3s)`. */
export const toTestCounts = (output: string): TestCounts => {
  const summary = output
    .replace(ANSI, '')
    .split('\n')
    .findLast(line => /^(ok|FAILED) \| /.test(line))

  const toCount = (label: string): number => Number(summary?.match(new RegExp(`(\\d+) ${label}`))?.[1] ?? 0)

  return { passed: toCount('passed'), failed: toCount('failed'), ignored: toCount('ignored') }
}

/**
 * Files that take long for their size: each runs `deno bundle` or a mock
 * registry in most of its tests. They go first and get a process each, as
 * the largest files do, so that two of them never share a process and run
 * in turn.
 */
export const SLOW_FILES: readonly string[] = [
  'cli/lib/install-headless.test.ts',
  'cli/lib/install-headless.failures.test.ts',
  'cli/lib/install-headless.versions.test.ts',
  'cli/lib/install-headless.workspace.test.ts'
]

/** Slow files first, in the order of `slow`, then the rest, largest first. */
export const toRunOrder = (sized: readonly { file: string; size: number }[], slow: readonly string[] = SLOW_FILES): string[] => {
  const toRank = (file: string): number => (slow.includes(file) ? slow.indexOf(file) : slow.length)

  return [...sized]
    .sort(
      (first, second) =>
        toRank(first.file) - toRank(second.file) || second.size - first.size || first.file.localeCompare(second.file)
    )
    .map(({ file }) => file)
}

/** How many files get a process each: the slow files and the 8 largest of the rest. */
const ALONE = SLOW_FILES.length + 8

/** How many of the other files share one process. */
const BATCH_SIZE = 12

/**
 * `files`, largest first, as batches: one for each of the first `alone`
 * files, then the rest `batchSize` at a time. A batch takes every
 * `batchSize`-th file of the rest, so each has files of every size and no
 * batch gets all the large ones.
 */
export const toBatches = (files: readonly string[], alone: number = ALONE, batchSize: number = BATCH_SIZE): string[][] => {
  const rest = files.slice(alone)
  const count = Math.ceil(rest.length / batchSize)

  return [
    ...files.slice(0, alone).map(file => [file]),
    ...Array.from({ length: count }, (_, batch) => rest.filter((_, index) => index % count === batch))
  ]
}

export type BatchResult = { files: readonly string[]; success: boolean; output: string; seconds: number }

/**
 * Runs `runBatch` for each batch, `jobs` at a time, and gives the results in
 * the order the batches ended. `onResult` is called as each batch ends. A
 * batch whose run throws, such as a process that could not start, is a
 * failed batch with the error as its output, and the other batches still run.
 */
export const runBatches = async (
  batches: readonly (readonly string[])[],
  jobs: number,
  runBatch: (files: readonly string[]) => Promise<BatchResult>,
  onResult: (result: BatchResult) => void
): Promise<BatchResult[]> => {
  const queue = [...batches]
  const results: BatchResult[] = []

  const work = async (): Promise<void> => {
    for (let files = queue.shift(); files !== undefined; files = queue.shift()) {
      const result = await runBatch(files).catch(
        (error): BatchResult => ({
          files,
          success: false,
          output: `Could not run the files: ${error instanceof Error ? error.message : String(error)}`,
          seconds: 0
        })
      )

      results.push(result)
      onResult(result)
    }
  }

  await Promise.all(Array.from({ length: Math.min(jobs, batches.length) }, work))

  return results
}

const denoRoot = fromFileUrl(new URL('..', import.meta.url))

/** Every test file under `cli`, relative to the workspace root with `/` separators, largest first. */
const findTestFiles = async (): Promise<string[]> => {
  const entries = await Array.fromAsync(walk(`${denoRoot}cli`, { includeDirs: false }))
  const sized = await Promise.all(
    entries
      .map(({ path }) => ({ path, file: relative(denoRoot, path).split(SEPARATOR).join('/') }))
      // The path from the workspace root, so a `node_modules` above the
      // repository leaves nothing out.
      .filter(({ file }) => isTestFile(file) && !file.split('/').includes('node_modules'))
      .map(async ({ path, file }) => ({ file, size: (await Deno.stat(path)).size }))
  )

  // The slow files and the largest ones start first: a long file that
  // started last would run alone at the end while the other processes had
  // nothing left to do. `toBatches` also takes the first of them as the ones
  // that run alone.
  return toRunOrder(sized)
}

/** The longest one batch may run. The slowest file takes about a minute and a half on a loaded laptop. */
const BATCH_TIMEOUT_MS = 10 * 60 * 1000

/** Reads `stream` to its end, adding each chunk to `chunks` as it arrives. */
const collect = async (stream: ReadableStream<Uint8Array>, chunks: Uint8Array[]): Promise<void> => {
  for await (const chunk of stream) chunks.push(chunk)
}

const toRunBatch =
  (coverage: string | undefined, timeoutMs: number = BATCH_TIMEOUT_MS) =>
  async (files: readonly string[]): Promise<BatchResult> => {
    const start = performance.now()
    const child = new Deno.Command(Deno.execPath(), {
      // Raw data only: a report from each process would read the data of
      // every process before it. `deno task coverage:report` makes one report.
      args: ['test', '--allow-all', ...(coverage ? [`--coverage=${coverage}`, '--coverage-raw-data-only'] : []), ...files],
      cwd: denoRoot,
      stdout: 'piped',
      stderr: 'piped'
    }).spawn()

    // One list for both streams, so the lines keep the order they came in.
    const chunks: Uint8Array[] = []
    const state = { timedOut: false }
    // A batch that never ends is stopped and reported with what it wrote, so
    // the run shows the test that hung.
    const timer = setTimeout(() => {
      state.timedOut = true
      try {
        child.kill('SIGKILL')
      } catch {
        // The process ended as the limit passed.
      }
    }, timeoutMs)

    const [{ success }] = await Promise.all([child.status, collect(child.stdout, chunks), collect(child.stderr, chunks)])

    clearTimeout(timer)

    const decoder = new TextDecoder()
    const output = chunks.map(chunk => decoder.decode(chunk, { stream: true })).join('')
    const seconds = (performance.now() - start) / 1000

    return state.timedOut
      ? { files, success: false, output: `${output}\nStopped: the batch ran for more than ${Math.round(timeoutMs / 1000)} seconds`, seconds }
      : { files, success, output, seconds }
  }

if (import.meta.main) {
  try {
    const { jobs, coverage, files: given, shard } = parseTestCliArgs(Deno.args, navigator.hardwareConcurrency)
    const files = given.length > 0 ? given : await findTestFiles()

    if (files.length === 0) throw new Error('No test file found under cli')

    // Files named on the command line run as one batch, in the order given.
    const batches = toRunPart(given.length > 0 ? [given] : toBatches(files), shard)
    const start = performance.now()
    const toLabel = (batch: readonly string[]): string => (batch.length === 1 ? batch[0] : `${batch.length} files from ${batch[0]}`)

    console.log(toRunLine(batches, jobs, shard))

    const results = await runBatches(batches, jobs, toRunBatch(coverage), ({ files: batch, success, output, seconds }) => {
      console.log(`\n--- ${success ? 'ok' : 'FAILED'} ${toLabel(batch)} (${seconds.toFixed(1)}s)\n${output.trimEnd()}`)
    })

    const failed = results.filter(({ success }) => !success)
    const counts = results.map(({ output }) => toTestCounts(output))
    const sum = (key: keyof TestCounts): number => counts.reduce((total, count) => total + count[key], 0)
    const seconds = Math.round((performance.now() - start) / 1000)

    if (failed.length > 0) {
      // The output of each batch above names the tests that failed. This is
      // the command that runs a failed batch again by itself.
      console.error(`\nFailed:\n${failed.map(({ files: batch }) => `  deno task test:cli ${batch.join(' ')}`).join('\n')}`)
    }

    console.log(
      `\n${failed.length > 0 ? 'FAILED' : 'ok'} | ${batches.flat().length} files | ${sum('passed')} passed | ${sum('failed')} failed | ${sum('ignored')} ignored (${seconds}s)`
    )

    if (failed.length > 0) Deno.exit(1)
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)
    Deno.exit(1)
  }
}
