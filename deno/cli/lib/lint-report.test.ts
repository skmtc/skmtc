import { assertEquals } from '@std/assert'
import { PROBLEMS_PER_RULE, toLintDocumentReport } from '@/lib/lint-report.ts'
import type { LintResult } from '@/lib/lint-types.ts'

const result = (code: string, severity: number, line: number, source = '/api.yaml'): LintResult => ({
  code,
  path: ['paths', `/${line}`],
  message: `${code} at ${line}`,
  severity,
  range: { start: { line, character: 2 }, end: { line, character: 5 } },
  source
})

Deno.test('the report has the shape of the Skmtc API: counts, then rules with their first problems', () => {
  const report = toLintDocumentReport({
    source: '/api.yaml',
    files: ['/api.yaml'],
    results: [result('b-rule', 1, 0), result('a-rule', 0, 3)]
  })

  assertEquals(report.counts, { error: 1, warn: 1, info: 0, hint: 0 })

  // Positions start at 1 here, and at 0 in `--format json`, which is Spectral's.
  assertEquals(report.rules[0], {
    code: 'a-rule',
    severity: 'error',
    count: 1,
    problems: [{ message: 'a-rule at 3', path: ['paths', '/3'], line: 4, character: 3 }]
  })
})

Deno.test('rules with errors come first, then the rules with the most problems', () => {
  const report = toLintDocumentReport({
    source: '/api.yaml',
    files: ['/api.yaml'],
    results: [
      result('few-warnings', 1, 0),
      result('many-warnings', 1, 1),
      result('many-warnings', 1, 2),
      result('an-error', 0, 3)
    ]
  })

  assertEquals(
    report.rules.map(({ code }) => code),
    ['an-error', 'many-warnings', 'few-warnings']
  )
})

Deno.test('a rule shows its first problems, and its count is of all of them', () => {
  const results = Array.from({ length: PROBLEMS_PER_RULE + 3 }, (_, line) => result('a-rule', 1, line))
  const [rule] = toLintDocumentReport({ source: '/api.yaml', files: ['/api.yaml'], results }).rules

  assertEquals(rule.count, PROBLEMS_PER_RULE + 3)
  assertEquals(rule.problems.length, PROBLEMS_PER_RULE)
})

Deno.test('a problem in a file that a $ref leads to names that file', () => {
  const report = toLintDocumentReport({
    source: '/api.yaml',
    files: ['/api.yaml', '/parts/pet.yaml'],
    results: [result('a-rule', 1, 0), result('a-rule', 1, 1, '/parts/pet.yaml')]
  })

  assertEquals(
    report.rules[0].problems.map(({ source }) => source),
    [undefined, '/parts/pet.yaml']
  )
})
