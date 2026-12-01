import * as v from 'valibot'

/**
 * What the linter (`lint/skmtc_lint.wasm`) answers. The results have the
 * shape of `spectral lint -f json`: positions start at 0, and `severity` is
 * 0 for an error, 1 for a warning, 2 for information and 3 for a hint.
 */

const position = v.object({ line: v.number(), character: v.number() })

const range = v.object({ start: position, end: position })

export const lintResultSchema = v.object({
  code: v.string(),
  path: v.array(v.string()),
  message: v.string(),
  severity: v.number(),
  range,
  source: v.string()
})

export type LintResult = v.InferOutput<typeof lintResultSchema>

/** Something in a ruleset that is wrong, or that the linter does not read. */
export const rulesetProblemSchema = v.object({
  message: v.string(),
  severity: v.number(),
  range,
  source: v.string()
})

export type RulesetProblem = v.InferOutput<typeof rulesetProblemSchema>

/** The answer of `finish`: the files that were read, and everything to report. */
export const lintOutcomeSchema = v.object({
  files: v.array(v.string()),
  results: v.array(lintResultSchema),
  ruleset: v.array(rulesetProblemSchema)
})

export type LintOutcome = v.InferOutput<typeof lintOutcomeSchema>

/** Spectral's names for the severities, in the order of their numbers. */
export const FAIL_SEVERITIES = ['error', 'warn', 'info', 'hint'] as const

export type FailSeverity = (typeof FAIL_SEVERITIES)[number]

export const toSeverityNumber = (severity: FailSeverity): number =>
  FAIL_SEVERITIES.indexOf(severity)

/** The formats of `--format` that `skmtc lint` writes. */
export const LINT_FORMATS = ['stylish', 'json', 'text', 'github-actions'] as const

export type LintFormat = (typeof LINT_FORMATS)[number]

/** The formats of `spectral lint` that `skmtc lint` does not write yet. */
export const UNSUPPORTED_LINT_FORMATS = [
  'junit',
  'html',
  'teamcity',
  'pretty',
  'sarif',
  'code-climate',
  'gitlab',
  'markdown'
] as const
