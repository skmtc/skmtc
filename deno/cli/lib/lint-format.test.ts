import { assert, assertStringIncludes } from '@std/assert'
import { formatLintResults } from '@/lib/lint-format.ts'
import { toLintDocumentReport } from '@/lib/lint-report.ts'
import { LINT_FORMATS, type LintResult } from '@/lib/lint-types.ts'

// What the formatters write is compared with Spectral's output in
// `lint-headless.test.ts`. These tests are about size: a document can have
// one result for each tab it is indented with, hundreds of thousands in all.

const MANY = 200_000

const results: LintResult[] = Array.from({ length: MANY }, (_, line) => ({
  code: 'parser',
  path: [],
  message: 'Using tabs can lead to unpredictable results',
  severity: 1,
  range: { start: { line, character: 0 }, end: { line, character: 1 } },
  source: '/api.yaml'
}))

Deno.test('every format writes 200,000 results, and in seconds', () => {
  const started = performance.now()

  for (const format of LINT_FORMATS) {
    // The trap: `Math.min(...severities)` in stylish threw a RangeError at
    // this size, and a group that is copied for each result took 53 s.
    const written = formatLintResults(format, { results, color: false, cwd: '/' })

    assert(written.length > MANY)
  }

  assertStringIncludes(
    formatLintResults('stylish', { results, color: false, cwd: '/' }),
    `${MANY} problems (0 errors, ${MANY} warnings, 0 infos, 0 hints)`
  )

  assert(performance.now() - started < 30_000)
})

Deno.test('a message with a line for each item is one line in a format with one line for a result', () => {
  const listed: LintResult[] = [
    {
      code: 'skmtc-not',
      path: ['components', 'schemas', 'X', 'not'],
      message: 'The setting controls it:\n- "strict": removes the schema.\n- "unknown": keeps the schema.',
      severity: 0,
      range: { start: { line: 3, character: 2 }, end: { line: 3, character: 5 } },
      source: '/api.yaml'
    }
  ]
  const oneLine = 'The setting controls it: - "strict": removes the schema. - "unknown": keeps the schema.'
  const write = (format: (typeof LINT_FORMATS)[number]) => formatLintResults(format, { results: listed, color: false, cwd: '/' })

  assertStringIncludes(write('stylish'), oneLine)
  assertStringIncludes(write('text'), `skmtc-not "${oneLine}"`)
  // The other formats have the lines: JSON as `\n`, and GitHub as `%0A`.
  assertStringIncludes(write('json'), 'controls it:\\n- \\"strict\\"')
  assertStringIncludes(write('github-actions'), 'controls it:%0A- "strict"')
})

Deno.test('the --json report of 200,000 results is made in seconds', () => {
  const started = performance.now()
  const report = toLintDocumentReport({ source: '/api.yaml', files: ['/api.yaml'], results })

  assert(report.rules[0].count === MANY)
  assert(performance.now() - started < 10_000)
})
