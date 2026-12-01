import * as vscode from 'vscode'
import { findOpen, isRulesetName } from '@/files'
import { LintedDocuments } from '@/linted-documents'
import { Linter } from '@/linter'

const TIME_LIMIT_MS = 20_000

export const activate = (context: vscode.ExtensionContext): void => {
  const log = vscode.window.createOutputChannel('Skmtc OpenAPI Lint', { log: true })
  const collection = vscode.languages.createDiagnosticCollection('skmtc-openapi-lint')
  const linter = new Linter({
    workerPath: context.asAbsolutePath('dist/lint-worker.cjs'),
    wasmPath: context.asAbsolutePath('dist/skmtc_lint.wasm'),
    timeLimitMs: TIME_LIMIT_MS
  })
  const documents = new LintedDocuments({ linter, log, collection })

  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{json,yaml,yml,js,mjs}')
  const changedOnDisk = (uri: vscode.Uri) => {
    // One that is open is followed in the editor.
    if (!findOpen(uri)) documents.saved(uri)
  }
  const cameOrWent = (uri: vscode.Uri) => {
    if (isRulesetName(uri)) documents.refresh()
    // With changes that are not saved, what is on disk does not matter.
    else if (!findOpen(uri)?.isDirty) documents.saved(uri)
  }

  context.subscriptions.push(
    log,
    collection,
    linter,
    documents,
    watcher,
    watcher.onDidChange(changedOnDisk),
    watcher.onDidCreate(cameOrWent),
    watcher.onDidDelete(cameOrWent),
    vscode.workspace.onDidOpenTextDocument((document) => documents.opened(document)),
    vscode.workspace.onDidCloseTextDocument(({ uri }) => documents.closed(uri)),
    vscode.workspace.onDidSaveTextDocument(({ uri }) => documents.saved(uri)),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (contentChanges.length > 0) documents.changed(document.uri)
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('skmtc.lint')) documents.refresh()
    })
  )
  vscode.workspace.textDocuments.forEach((document) => documents.opened(document))
}
