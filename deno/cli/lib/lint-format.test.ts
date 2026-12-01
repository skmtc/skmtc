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

Deno.test('the --json report of 200,000 results is made in seconds', () => {
  const started = performance.now()
  const report = toLintDocumentReport({ source: '/api.yaml', files: ['/api.yaml'], results })

  assert(report.rules[0].count === MANY)
  assert(performance.now() - started < 10_000)
})
