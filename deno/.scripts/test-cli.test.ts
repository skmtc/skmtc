import { assertEquals, assertThrows } from '@std/assert'
import { type FileResult, isTestFile, parseTestCliArgs, runFiles, toTestCounts } from './test-cli.ts'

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
  assertEquals(parseTestCliArgs([], 8), { jobs: 8, coverage: undefined, files: [] })
  assertEquals(parseTestCliArgs(['--jobs=2', '--coverage=coverage', 'cli/a.test.ts'], 8), {
    jobs: 2,
    coverage: 'coverage',
    files: ['cli/a.test.ts']
  })
})

Deno.test('parseTestCliArgs - refuses an unknown option and a number of jobs that is not 1 or more', () => {
  assertThrows(() => parseTestCliArgs(['--parallel'], 8), Error, 'Unknown option --parallel')
  assertThrows(() => parseTestCliArgs(['--jobs=0'], 8), Error, '--jobs takes a whole number')
  assertThrows(() => parseTestCliArgs(['--jobs=two'], 8), Error, '--jobs takes a whole number')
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

Deno.test('runFiles - runs every file once, never more than the number of jobs at a time', async () => {
  const files = ['a', 'b', 'c', 'd', 'e']
  const state = { running: 0, most: 0 }
  const seen: string[] = []

  const runFile = async (file: string): Promise<FileResult> => {
    state.running += 1
    state.most = Math.max(state.most, state.running)
    await new Promise(resolve => setTimeout(resolve, 5))
    state.running -= 1

    return { file, success: file !== 'c', output: '', seconds: 0 }
  }

  const results = await runFiles(files, 2, runFile, ({ file }) => seen.push(file))

  assertEquals(state.most, 2)
  assertEquals(results.map(({ file }) => file).sort(), files)
  assertEquals(seen.sort(), files)
  assertEquals(results.filter(({ success }) => !success).map(({ file }) => file), ['c'])
})
