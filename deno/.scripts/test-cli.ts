#!/usr/bin/env -S deno run --allow-read --allow-run
/**
 * Runs the `cli` tests with one `deno test` process for each test file,
 * several processes at a time.
 *
 * `deno test --parallel` runs the files as threads of one process. Many `cli`
 * tests change what the whole process sees, the working folder with
 * `Deno.chdir` and environment variables such as `JSR_URL` and `DENO_DIR`,
 * so one file's folder or registry leaks into another's. A process for each
 * file gives each its own folder and environment, so the files can run side
 * by side as they are.
 *
 * Usage:
 *   deno task test:cli
 *   deno task test:cli --jobs=2
 *   deno task test:cli --coverage=coverage    (raw data, for `deno task coverage:report`)
 *   deno task test:cli cli/lib/install-headless.test.ts
 *
 * The output of a file prints when the file ends, so the lines of two files
 * never mix. The files that failed are named again at the end.
 */

import { walk } from '@std/fs'
import { fromFileUrl, relative, SEPARATOR } from '@std/path'

const TEST_FILE = /(^|[._/\\])test\.(ts|tsx|mts|js|mjs|jsx)$/

/** Whether `deno test` would run `path` as a test file. */
export const isTestFile = (path: string): boolean => TEST_FILE.test(path)

export type TestCliArgs = {
  /** How many files run at a time. */
  jobs: number
  /** The folder `deno test --coverage` writes to, when coverage is wanted. */
  coverage: string | undefined
  /** The test files to run, in place of every test file under `cli`. */
  files: string[]
}

/** The arguments of the task. `defaultJobs` is the number of files at a time when `--jobs` is absent. */
export const parseTestCliArgs = (args: readonly string[], defaultJobs: number): TestCliArgs => {
  const jobsArg = args.find(arg => arg.startsWith('--jobs='))
  const coverageArg = args.find(arg => arg.startsWith('--coverage='))
  const unknown = args.find(arg => arg.startsWith('--') && arg !== jobsArg && arg !== coverageArg)

  if (unknown) {
    throw new Error(`Unknown option ${unknown}. Options: --jobs=<number>, --coverage=<folder>`)
  }

  const jobs = jobsArg ? Number(jobsArg.slice('--jobs='.length)) : defaultJobs

  if (!Number.isInteger(jobs) || jobs < 1) {
    throw new Error(`--jobs takes a whole number of 1 or more, got ${jobsArg}`)
  }

  return {
    jobs,
    coverage: coverageArg?.slice('--coverage='.length),
    files: args.filter(arg => !arg.startsWith('--'))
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

export type FileResult = { file: string; success: boolean; output: string; seconds: number }

/**
 * Runs `runFile` for each file, `jobs` at a time, and gives the results in
 * the order the files ended. `onResult` is called as each file ends.
 */
export const runFiles = async (
  files: readonly string[],
  jobs: number,
  runFile: (file: string) => Promise<FileResult>,
  onResult: (result: FileResult) => void
): Promise<FileResult[]> => {
  const queue = [...files]
  const results: FileResult[] = []

  const work = async (): Promise<void> => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const result = await runFile(file)

      results.push(result)
      onResult(result)
    }
  }

  await Promise.all(Array.from({ length: Math.min(jobs, files.length) }, work))

  return results
}

const denoRoot = fromFileUrl(new URL('..', import.meta.url))

/** Every test file under `cli`, relative to the workspace root with `/` separators, largest first. */
const findTestFiles = async (): Promise<string[]> => {
  const entries = await Array.fromAsync(walk(`${denoRoot}cli`, { includeDirs: false, skip: [/node_modules/] }))
  const sized = await Promise.all(
    entries
      .filter(({ path }) => isTestFile(path))
      .map(async ({ path }) => ({
        file: relative(denoRoot, path).split(SEPARATOR).join('/'),
        size: (await Deno.stat(path)).size
      }))
  )

  // The largest files start first: a long file that started last would run
  // alone at the end while the other processes had nothing left to do.
  return sized.sort((first, second) => second.size - first.size || first.file.localeCompare(second.file)).map(({ file }) => file)
}

const decoder = new TextDecoder()

const toRunFile =
  (coverage: string | undefined) =>
  async (file: string): Promise<FileResult> => {
    const start = performance.now()
    const { success, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      // Raw data only: a report from each process would read the data of
      // every file before it. `deno task coverage:report` makes one report.
      args: ['test', '--allow-all', ...(coverage ? [`--coverage=${coverage}`, '--coverage-raw-data-only'] : []), file],
      cwd: denoRoot,
      stdout: 'piped',
      stderr: 'piped'
    }).output()

    return {
      file,
      success,
      output: `${decoder.decode(stdout)}${decoder.decode(stderr)}`,
      seconds: (performance.now() - start) / 1000
    }
  }

if (import.meta.main) {
  try {
    const { jobs, coverage, files: given } = parseTestCliArgs(Deno.args, navigator.hardwareConcurrency)
    const files = given.length > 0 ? given : await findTestFiles()
    const start = performance.now()

    console.log(`Running ${files.length} test files, ${jobs} at a time`)

    const results = await runFiles(files, jobs, toRunFile(coverage), ({ file, success, output, seconds }) => {
      console.log(`\n--- ${success ? 'ok' : 'FAILED'} ${file} (${seconds.toFixed(1)}s)\n${output.trimEnd()}`)
    })

    const failed = results.filter(({ success }) => !success)
    const counts = results.map(({ output }) => toTestCounts(output))
    const sum = (key: keyof TestCounts): number => counts.reduce((total, count) => total + count[key], 0)
    const seconds = Math.round((performance.now() - start) / 1000)

    if (failed.length > 0) {
      console.error(`\nFailed files:\n${failed.map(({ file }) => `  ${file}`).join('\n')}`)
    }

    console.log(
      `\n${failed.length > 0 ? 'FAILED' : 'ok'} | ${files.length} files | ${sum('passed')} passed | ${sum('failed')} failed | ${sum('ignored')} ignored (${seconds}s)`
    )

    if (failed.length > 0) Deno.exit(1)
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)
    Deno.exit(1)
  }
}
