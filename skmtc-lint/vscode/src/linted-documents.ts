import { match } from 'ts-pattern'
import * as vscode from 'vscode'
import { toDiagnostics, toKey, toNotice, type FileDiagnostics } from '@/diagnostics'
import { findRuleset, isRulesetName, readDocument, readFile } from '@/files'
import type { Linter } from '@/linter'
import { mayBeOpenApi } from '@/openapi'
import type { LintOutcome, LoadedFile, SourceFile } from '@/protocol'
import { getSettings, isChosen, type MinimumSeverity } from '@/settings'

/** How long typing must pause before a document is linted. */
const PAUSE_MS = 300

/** A document that is linted, with the files it is made of. */
type LintedDocument = {
  uri: vscode.Uri
  /** Grows with each change to one of its files: results of an older one are not shown. */
  revision: number
  /** Runs when typing pauses. */
  timer?: NodeJS.Timeout
  /** The revision being linted. */
  linting?: number
  /** How long linting took: a document that takes longer gets a longer pause. */
  tookMs: number
  /** The files that were asked for, found or not, and the ruleset's. By URI. */
  files: Set<string>
  diagnostics: FileDiagnostics
}

/** What the documents are linted with, and where their problems are shown. */
export type LintedDocumentsOptions = {
  linter: Linter
  log: vscode.LogOutputChannel
  collection: vscode.DiagnosticCollection
}

/**
 * The documents that are linted: the OpenAPI documents that are open, and
 * those with a file that is. Going from a document to one of its files closes
 * it, when it was only previewed, and the file should keep its problems.
 */
export class LintedDocuments {
  private readonly documents = new Map<string, LintedDocument>()

  constructor(private readonly options: LintedDocumentsOptions) {}

  opened(document: vscode.TextDocument): void {
    const { uri } = document
    // It may be one of another document's files, with other text than on disk.
    if (document.isDirty) this.changed(uri)
    if (!isChosen(document) || this.documents.has(uri.toString())) return
    const linted: LintedDocument = { uri, revision: 0, tookMs: 0, files: new Set(), diagnostics: new Map() }
    this.documents.set(uri.toString(), linted)
    void this.lint(linted)
  }

  closed(uri: vscode.Uri): void {
    // What was not saved is gone.
    this.changed(uri)
    const open = new Set(vscode.workspace.textDocuments.filter((d) => !d.isClosed).map((d) => d.uri.toString()))
    open.delete(uri.toString())
    for (const linted of this.documents.values()) {
      const isOpen = (file: string) => open.has(file) && !isRulesetName(vscode.Uri.parse(file))
      if (!open.has(linted.uri.toString()) && ![...linted.files].some(isOpen)) this.remove(linted)
    }
  }

  /** A file changed, in the editor or on disk. */
  changed(uri: vscode.Uri): void {
    this.touch({ uri, when: 'onType' })
  }

  saved(uri: vscode.Uri): void {
    this.touch({ uri, when: 'onSave' })
  }

  /** The settings, or the rulesets there are, changed. */
  refresh(): void {
    for (const linted of this.documents.values()) {
      const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === linted.uri.toString())
      if (open && !isChosen(open)) this.remove(linted)
      else {
        linted.revision++
        void this.lint(linted)
      }
    }
    vscode.workspace.textDocuments.forEach((document) => {
      if (isChosen(document) && !this.documents.has(document.uri.toString())) this.opened(document)
    })
  }

  dispose(): void {
    for (const { timer } of this.documents.values()) clearTimeout(timer)
    this.documents.clear()
  }

  private touch({ uri, when }: TouchArgs): void {
    const key = uri.toString()
    for (const linted of this.documents.values()) {
      if (linted.uri.toString() !== key && !linted.files.has(key)) continue
      if (getSettings(linted.uri).run === 'onSave' && when === 'onType') continue
      linted.revision++
      clearTimeout(linted.timer)
      linted.timer = setTimeout(() => void this.lint(linted), Math.max(PAUSE_MS, linted.tookMs))
    }
  }

  private remove(linted: LintedDocument): void {
    clearTimeout(linted.timer)
    this.documents.delete(linted.uri.toString())
    this.publish(this.toUris(linted))
  }

  private async lint(linted: LintedDocument): Promise<void> {
    const { uri, revision } = linted
    if (linted.linting === revision) return
    linted.linting = revision
    const isCurrent = () => this.documents.get(uri.toString()) === linted && linted.revision === revision

    const started = performance.now()
    const texts = new Map<string, string>()
    const asked = new Set<string>()
    const diagnostics = await this.run({ uri, texts, asked, log: isCurrent })
    if (linted.linting === revision) linted.linting = undefined
    // It was closed or changed meanwhile; a change has its own turn.
    if (!isCurrent()) return

    linted.tookMs = performance.now() - started
    const before = this.toUris(linted)
    linted.files = asked
    linted.diagnostics = diagnostics
    this.publish([...before, ...this.toUris(linted)])
  }

  /** Lints a document as it is now. */
  private async run({ uri, texts, asked, log }: RunArgs): Promise<FileDiagnostics> {
    const path = toPath(uri)
    const text = await readDocument(uri).catch(() => '')
    if (!mayBeOpenApi(text)) return new Map()
    texts.set(path, text)

    const started = performance.now()
    const rulesetUri = await findRuleset({ uri, setting: getSettings(uri).ruleset })
    const ruleset = rulesetUri && (await this.load({ uri, path: rulesetUri.path, texts, asked }))
    const outcome = await this.options.linter.lint({
      document: { path, text },
      ruleset: ruleset && 'text' in ruleset ? ruleset : undefined,
      load: (paths) => Promise.all(paths.map((path) => this.load({ uri, path, texts, asked })))
    })
    if (log()) this.logOutcome({ uri, outcome, tookMs: performance.now() - started })

    const diagnostics = toDiagnostics({ path, outcome, getText: (path) => texts.get(path) ?? '' })
    if (!ruleset || 'text' in ruleset) return diagnostics
    const notice = toNotice({ path, message: `The ruleset "${getSettings(uri).ruleset || ruleset.path}" cannot be read.` })
    return new Map([...diagnostics, [path, [...(diagnostics.get(path) ?? []), ...(notice.get(path) ?? [])]]])
  }

  /** Reads one of a document's files. */
  private async load({ uri, path, texts, asked }: LoadArgs): Promise<LoadedFile> {
    const file = uri.with({ path })
    asked.add(file.toString())
    try {
      const text = await readFile(file)
      texts.set(path, text)
      return { path, text } satisfies SourceFile
    } catch {
      return { path, error: `"${vscode.workspace.asRelativePath(file)}" cannot be read.` }
    }
  }

  /** The files a document has problems in. */
  private toUris({ uri, diagnostics }: LintedDocument): vscode.Uri[] {
    return [...diagnostics.keys()].map((path) => toUri({ uri, path }))
  }

  /** Shows the problems of files, from all documents they are part of. */
  private publish(uris: vscode.Uri[]): void {
    for (const [key, uri] of new Map(uris.map((uri) => [uri.toString(), uri]))) {
      const found = new Map<string, vscode.Diagnostic>()
      for (const { uri, diagnostics } of this.documents.values()) {
        const least = toLeast(getSettings(uri).minimumSeverity)
        for (const [path, problems] of diagnostics) {
          if (toUri({ uri, path }).toString() !== key) continue
          problems.filter(({ severity }) => severity <= least).forEach((problem) => found.set(toKey(problem), problem))
        }
      }
      if (found.size > 0) this.options.collection.set(uri, [...found.values()])
      else this.options.collection.delete(uri)
    }
  }

  private logOutcome({ uri, outcome, tookMs }: LogOutcomeArgs): void {
    const { log } = this.options
    const path = vscode.workspace.asRelativePath(uri)
    const took = `${Math.round(tookMs)} ms`
    match(outcome)
      .with({ kind: 'results' }, ({ files, results }) =>
        log.info(`${path}: ${results.length} results in ${files.length} files, ${took}`)
      )
      .with({ kind: 'crashed' }, ({ reason }) => log.error(`${path}: ${reason}`))
      .otherwise(({ kind }) => log.warn(`${path}: ${kind} after ${took}`))
  }
}

/** A file that changed, and whether it was typed in or saved. */
type TouchArgs = {
  uri: vscode.Uri
  when: 'onType' | 'onSave'
}

/** A document to lint, and where to note what is read. */
type RunArgs = {
  uri: vscode.Uri
  /** By path. */
  texts: Map<string, string>
  /** By URI. */
  asked: Set<string>
  /** Whether the outcome is worth a line in the log. */
  log: () => boolean
}

/** One of a document's files. */
type LoadArgs = Omit<RunArgs, 'log'> & {
  path: string
}

/** A document, what came of it and how long that took. */
type LogOutcomeArgs = {
  uri: vscode.Uri
  outcome: LintOutcome
  tookMs: number
}

/** A document, and the path of one of its files. */
type ToUriArgs = {
  uri: vscode.Uri
  path: string
}

/** A document that is not saved has no path: its `$ref`s to files lead nowhere. */
const toPath = (uri: vscode.Uri): string => (uri.scheme === 'untitled' ? '' : uri.path)

const toUri = ({ uri, path }: ToUriArgs): vscode.Uri => (path === '' ? uri : uri.with({ path }))

const toLeast = (severity: MinimumSeverity): vscode.DiagnosticSeverity =>
  match(severity)
    .with('error', () => vscode.DiagnosticSeverity.Error)
    .with('warning', () => vscode.DiagnosticSeverity.Warning)
    .with('information', () => vscode.DiagnosticSeverity.Information)
    .with('hint', () => vscode.DiagnosticSeverity.Hint)
    .exhaustive()
