import { FAIL_SEVERITIES, type FailSeverity, type LintResult } from '@/lib/lint-types.ts'

/**
 * The report of `skmtc lint --json`: for each document, the report that
 * `POST /v1/lint` of the Skmtc API gives (`LintReport` there). It has the
 * counts of the whole document, and for each rule its count and its first
 * problems. A document can have hundreds of thousands of problems, which is
 * more than a reader wants. `--format json` writes all of them.
 */

/** How many problems of a rule the report shows. */
export const PROBLEMS_PER_RULE = 5

export type LintCounts = Record<FailSeverity, number>

type LintProblem = {
  message: string
  /** The keys from the root of the document to the value that has the problem. */
  path: string[]
  /** The line the problem starts on, from 1. */
  line: number
  /** The character on the line, in UTF-16 code units, from 1. */
  character: number
  /** The file the problem is in, when it is not the document itself. */
  source?: string
}

type LintRule = {
  code: string
  severity: FailSeverity
  /** How many problems the rule has in the document. */
  count: number
  problems: LintProblem[]
}

export type LintDocumentReport = {
  source: string
  /** The files that were read: the document, then those its `$ref`s lead to. */
  files: string[]
  counts: LintCounts
  rules: LintRule[]
}

export const toLintCounts = (results: LintResult[]): LintCounts => {
  const count = (severity: number) => results.filter(result => result.severity === severity).length

  return { error: count(0), warn: count(1), info: count(2), hint: count(3) }
}

type ToLintDocumentReportArgs = {
  source: string
  files: string[]
  results: LintResult[]
}

export const toLintDocumentReport = ({
  source,
  files,
  results
}: ToLintDocumentReportArgs): LintDocumentReport => {
  // One group for each rule and severity: the parser has errors and warnings.
  const groups = new Map<string, LintResult[]>()

  for (const result of results) {
    const key = `${result.severity} ${result.code}`

    const group = groups.get(key)

    // Pushed, not copied: a document can have hundreds of thousands of results.
    if (group === undefined) {
      groups.set(key, [result])
    } else {
      group.push(result)
    }
  }

  // Rules with errors first, then the rules with the most problems.
  const rules = [...groups.values()]
    .sort(
      (a, b) =>
        a[0].severity - b[0].severity ||
        b.length - a.length ||
        (a[0].code < b[0].code ? -1 : 1)
    )
    .map(group => ({
      code: group[0].code,
      severity: FAIL_SEVERITIES[group[0].severity],
      count: group.length,
      problems: group.slice(0, PROBLEMS_PER_RULE).map(result => ({
        message: result.message,
        path: result.path,
        line: result.range.start.line + 1,
        character: result.range.start.character + 1,
        ...(result.source === source ? {} : { source: result.source })
      }))
    }))

  return { source, files, counts: toLintCounts(results), rules }
}
