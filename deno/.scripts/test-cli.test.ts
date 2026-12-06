import { assertEquals, assertThrows } from '@std/assert'
import { exists } from '@std/fs'
import {
  type BatchResult,
  isTestFile,
  parseTestCliArgs,
  runBatches,
  SLOW_FILES,
  toBatches,
  toRunLine,
  toRunOrder,
  toRunPart,
  toShardBatches,
  toTestCounts
} from './test-cli.ts'

Deno.test('isTestFile - takes the names deno test runs, and no other', () => {
  assertEquals(
    ['cli/lib/a.test.ts', 'cli/components/View.test.tsx', 'cli/lib/a_test.ts', 'cli\\lib\\a.test.ts', 'cli/test.ts'].map(isTestFile),
    [true, true, true, true, true]
  )
  assertEquals(
    ['cli/lib/a.ts', 'cli/tests/helpers.ts', 'cli/lib/latest.ts', 'cli/lib/a.test.ts.snap', 'cli/lib/a.test.json'].map(isTestFile),
    [false, false, false, false, false]
  )
})

Deno.test('parseTestCliArgs - reads the options and the files, and has a default number of jobs', () => {
  assertEquals(parseTestCliArgs([], 8), { jobs: 8, coverage: undefined, files: [], shard: undefined })
  assertEquals(parseTestCliArgs(['--jobs=2', '--coverage=coverage', 'cli/a.test.ts'], 8), {
    jobs: 2,
    coverage: 'coverage',
    files: ['cli/a.test.ts'],
    shard: undefined
  })
  assertEquals(parseTestCliArgs(['--shard=2/3'], 8).shard, { index: 2, count: 3 })
})

Deno.test('parseTestCliArgs - refuses an unknown option, a repeated one, an empty folder and a number of jobs that is not 1 or more', () => {
  assertThrows(() => parseTestCliArgs(['--parallel'], 8), Error, 'Unknown option --parallel')
  assertThrows(() => parseTestCliArgs(['--jobs=0'], 8), Error, '--jobs takes a whole number')
  assertThrows(() => parseTestCliArgs(['--jobs=two'], 8), Error, '--jobs takes a whole number')
  assertThrows(() => parseTestCliArgs(['-q'], 8), Error, 'Unknown option -q')
  assertThrows(() => parseTestCliArgs(['--jobs=2', '--jobs=4'], 8), Error, 'more than once: --jobs=2 --jobs=4')
  assertThrows(() => parseTestCliArgs(['--coverage='], 8), Error, '--coverage takes a folder')
  assertThrows(() => parseTestCliArgs(['--shard=3/2'], 8), Error, '--shard takes a part')
  assertThrows(() => parseTestCliArgs(['--shard=0/2'], 8), Error, '--shard takes a part')
  assertThrows(() => parseTestCliArgs(['--shard=half'], 8), Error, '--shard takes a part')
})

Deno.test('toTestCounts - reads the last summary line, with or without colour', () => {
  assertEquals(toTestCounts('a ... ok (1ms)\n\nok | 12 passed (3 steps) | 0 failed | 1 ignored (3s)\n'), {
    passed: 12,
    failed: 0,
    ignored: 1
  })
  assertEquals(toTestCounts('\x1b[31mFAILED\x1b[0m | 4 passed | 2 failed \x1b[38;5;245m(1s)\x1b[0m\n'), {
    passed: 4,
    failed: 2,
    ignored: 0
  })
  assertEquals(toTestCounts('error: Module not found'), { passed: 0, failed: 0, ignored: 0 })
})

Deno.test('toBatches - the first files run alone, and the rest share, each batch with files of every size', () => {
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']

  assertEquals(toBatches(files, 2, 3), [['a'], ['b'], ['c', 'f', 'i'], ['d', 'g'], ['e', 'h']])
  assertEquals(toBatches(files, 2, 100), [['a'], ['b'], ['c', 'd', 'e', 'f', 'g', 'h', 'i']])
  assertEquals(toBatches(['a'], 2, 3), [['a']])
  assertEquals(toBatches([], 2, 3), [])
  assertEquals(toBatches(files).flat().sort(), files)
})

Deno.test('runBatches - runs every batch once, never more than the number of jobs at a time', async () => {
  const batches = [['a'], ['b'], ['c', 'd'], ['e'], ['f']]
  const state = { running: 0, most: 0 }
  const seen: string[] = []

  const runBatch = async (files: readonly string[]): Promise<BatchResult> => {
    state.running += 1
    state.most = Math.max(state.most, state.running)
    await new Promise(resolve => setTimeout(resolve, 5))
    state.running -= 1

    return { files, success: files[0] !== 'c', output: '', seconds: 0 }
  }

  const results = await runBatches(batches, 2, runBatch, ({ files }) => seen.push(...files))

  assertEquals(state.most, 2)
  assertEquals(results.flatMap(({ files }) => files).sort(), ['a', 'b', 'c', 'd', 'e', 'f'])
  assertEquals(seen.sort(), ['a', 'b', 'c', 'd', 'e', 'f'])
  assertEquals(results.filter(({ success }) => !success).map(({ files }) => files), [['c', 'd']])
})

Deno.test('runBatches - a batch whose run throws is a failed batch, and the others still run', async () => {
  const runBatch = (files: readonly string[]): Promise<BatchResult> =>
    files[0] === 'b'
      ? Promise.reject(new Error('too many open files'))
      : Promise.resolve({ files, success: true, output: '', seconds: 0 })

  const results = await runBatches([['a'], ['b'], ['c']], 1, runBatch, () => {})

  assertEquals(
    results.map(({ files, success, output }) => ({ files, success, output })),
    [
      { files: ['a'], success: true, output: '' },
      { files: ['b'], success: false, output: 'Could not run the files: too many open files' },
      { files: ['c'], success: true, output: '' }
    ]
  )
})

Deno.test('toShardBatches - the shards together hold every batch once', () => {
  const batches = ['a', 'b', 'c', 'd', 'e']

  assertEquals(toShardBatches(batches, { index: 1, count: 2 }), ['a', 'd', 'e'])
  assertEquals(toShardBatches(batches, { index: 2, count: 2 }), ['b', 'c'])
  assertEquals(toShardBatches(batches, { index: 2, count: 3 }), ['b', 'e'])
  assertEquals(toShardBatches(['a'], { index: 2, count: 2 }), [])
  assertEquals(toShardBatches(batches, { index: 1, count: 1 }), batches)
})

Deno.test('toRunPart - a part with no batch is an error, not a run that passes', () => {
  const whole = [['a'], ['b'], ['c']]

  assertEquals(toRunPart(whole, undefined), whole)
  assertEquals(toRunPart(whole, { index: 2, count: 2 }), [['b'], ['c']])
  // Files named on the command line are one batch.
  assertEquals(toRunPart([['a', 'b']], { index: 1, count: 2 }), [['a', 'b']])
  assertThrows(() => toRunPart([['a', 'b']], { index: 2, count: 2 }), Error, 'Part 2 of 2 has no test file to run')
})

Deno.test('toRunLine - counts the files of this part and names the part', () => {
  const batches = [['a'], ['b', 'c']]

  assertEquals(toRunLine(batches, 4, undefined), 'Running 3 test files in 2 processes, 4 at a time')
  assertEquals(toRunLine(batches, 4, { index: 1, count: 2 }), 'Running 3 test files in 2 processes, 4 at a time (part 1 of 2)')
})

Deno.test('toRunOrder - slow files go first in their own order, then the rest, largest first', () => {
  const sized = [
    { file: 'small', size: 1 },
    { file: 'slow-b', size: 2 },
    { file: 'large', size: 9 },
    { file: 'slow-a', size: 3 },
    { file: 'also-large', size: 9 }
  ]

  assertEquals(toRunOrder(sized, ['slow-a', 'slow-b']), ['slow-a', 'slow-b', 'also-large', 'large', 'small'])
})

Deno.test('SLOW_FILES - each one is a test file that exists', async () => {
  for (const file of SLOW_FILES) {
    assertEquals(isTestFile(file), true, file)
    assertEquals(await exists(new URL(`../${file}`, import.meta.url)), true, `${file} is renamed or gone: update SLOW_FILES`)
  }
})
