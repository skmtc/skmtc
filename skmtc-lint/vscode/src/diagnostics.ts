import { match } from 'ts-pattern'
import * as vscode from 'vscode'
import { getRuleDocs, isNotOpenApi } from '@/openapi'
import type { LintOutcome, ResultRange, Severity } from '@/protocol'
import { toUnderline } from '@/underline'

export const SOURCE = 'skmtc'

/** A linted document, what came of it and how its files read. */
export type ToDiagnosticsArgs = {
  /** The document's path. */
  path: string
  outcome: LintOutcome
  getText: (path: string) => string
}

/** Problems by the path of the file they are in. */
export type FileDiagnostics = Map<string, vscode.Diagnostic[]>

export const toDiagnostics = ({ path, outcome, getText }: ToDiagnosticsArgs): FileDiagnostics =>
  match(outcome)
    .with({ kind: 'results' }, ({ results, ruleset }): FileDiagnostics => {
      if (isNotOpenApi(results)) return new Map()
      const byFile = new Map<string, Problem[]>()
      for (const problem of [...results, ...ruleset.map((problem) => ({ ...problem, code: 'ruleset' }))]) {
        const problems = byFile.get(problem.source)
        if (problems) problems.push(problem)
        else byFile.set(problem.source, [problem])
      }
      return new Map(
        [...byFile].map(([file, problems]) => {
          const lines = getText(file).split('\n')
          return [file, problems.map((problem) => toDiagnostic({ problem, lines }))]
        })
      )
    })
    .with({ kind: 'refused' }, () =>
      toNotice({ path, message: 'This document nests too deep, or grows too large through aliases, to be linted.' })
    )
    .with({ kind: 'stopped' }, ({ seconds }) =>
      toNotice({ path, message: `Linting this document was stopped after ${seconds} seconds.` })
    )
    .with({ kind: 'crashed' }, () =>
      toNotice({ path, message: 'The linter failed on this document. The output of Skmtc OpenAPI Lint has the reason.' })
    )
    .exhaustive()

/** A message for a document as a whole. */
export type ToNoticeArgs = {
  path: string
  message: string
}

/** A document that was not linted says so, rather than look free of problems. */
export const toNotice = ({ path, message }: ToNoticeArgs): FileDiagnostics => {
  const diagnostic = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 0), message, vscode.DiagnosticSeverity.Information)
  diagnostic.source = SOURCE
  return new Map([[path, [diagnostic]]])
}

/** A problem in a document or a ruleset. */
type Problem = {
  code: string
  message: string
  severity: Severity
  range: ResultRange
}

/** A problem, and the lines of its file. */
type ToDiagnosticArgs = {
  problem: Problem
  lines: string[]
}

const toDiagnostic = ({ problem, lines }: ToDiagnosticArgs): vscode.Diagnostic => {
  const { code, message, severity, range } = problem
  const { start, end } = toUnderline({ range, lineText: lines[range.start.line]?.trimEnd() ?? '' })
  const underline = new vscode.Range(start.line, start.character, end.line, end.character)
  const diagnostic = new vscode.Diagnostic(underline, message, toSeverity(severity))
  const docs = getRuleDocs(code)
  diagnostic.source = SOURCE
  diagnostic.code = docs ? { value: code, target: vscode.Uri.parse(docs) } : code
  return diagnostic
}

const toSeverity = (severity: Severity): vscode.DiagnosticSeverity =>
  match(severity)
    .with(0, () => vscode.DiagnosticSeverity.Error)
    .with(1, () => vscode.DiagnosticSeverity.Warning)
    .with(2, () => vscode.DiagnosticSeverity.Information)
    .with(3, () => vscode.DiagnosticSeverity.Hint)
    .exhaustive()

/** What sets a problem apart from others in its file. */
export const toKey = ({ code, message, range }: vscode.Diagnostic): string =>
  [typeof code === 'object' ? code.value : code, range.start.line, range.start.character, message].join('|')
