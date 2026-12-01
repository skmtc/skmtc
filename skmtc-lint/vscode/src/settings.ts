import * as vscode from 'vscode'

/** The least severe problems to show. */
export type MinimumSeverity = 'error' | 'warning' | 'information' | 'hint'

/** The extension's settings for a document. */
export type Settings = {
  enabled: boolean
  minimumSeverity: MinimumSeverity
  run: 'onType' | 'onSave'
  /** Globs; those that start with `!` leave files out. */
  files: string[]
  languages: string[]
  /** A ruleset's path, or nothing to look for one. */
  ruleset: string
}

export const getSettings = (uri: vscode.Uri): Settings => {
  const settings = vscode.workspace.getConfiguration('skmtc.lint', uri)
  return {
    enabled: settings.get('enabled', true),
    minimumSeverity: settings.get<MinimumSeverity>('minimumSeverity', 'hint'),
    run: settings.get<'onType' | 'onSave'>('run', 'onType'),
    files: settings.get<string[]>('files', []),
    languages: settings.get<string[]>('languages', ['json', 'jsonc', 'yaml']),
    ruleset: settings.get('ruleset', '')
  }
}

/** Left out are views of a document, such as the old side of a diff. */
const SCHEMES = new Set(['file', 'untitled', 'vscode-remote', 'vscode-vfs'])

/** Whether the settings choose a document to be linted. */
export const isChosen = (document: vscode.TextDocument): boolean => {
  const { enabled, files, languages } = getSettings(document.uri)
  if (!enabled || !SCHEMES.has(document.uri.scheme) || !languages.includes(document.languageId)) return false

  const fits = (glob: string) => vscode.languages.match({ pattern: toPattern({ glob, uri: document.uri }) }, document) > 0
  const out = files.filter((glob) => glob.startsWith('!')).map((glob) => glob.slice(1))
  const among = files.filter((glob) => !glob.startsWith('!'))
  return (among.length === 0 || among.some(fits)) && !out.some(fits)
}

/** A glob, and the document it is for. */
type ToPatternArgs = {
  glob: string
  uri: vscode.Uri
}

/** A glob is relative to the workspace folder. One with no `/` is for names. */
const toPattern = ({ glob, uri }: ToPatternArgs): vscode.GlobPattern => {
  const anywhere = glob.includes('/') ? glob : `**/${glob}`
  const folder = vscode.workspace.getWorkspaceFolder(uri)
  return folder ? new vscode.RelativePattern(folder, anywhere) : anywhere
}
