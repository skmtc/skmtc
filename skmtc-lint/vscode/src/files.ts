import * as vscode from 'vscode'

/** A document's text as it is in the editor, or on disk when it is not open. */
export const readDocument = async (uri: vscode.Uri): Promise<string> => findOpen(uri)?.getText() ?? readDisk(uri)

/**
 * The text of a file that a document refers to: what is not saved, or what is
 * on disk. The editor keeps a file's text for a while after it is closed, also
 * when the file is gone. Throws when it cannot be read.
 */
export const readFile = async (uri: vscode.Uri): Promise<string> => {
  const open = findOpen(uri)
  return open?.isDirty ? open.getText() : readDisk(uri)
}

const readDisk = async (uri: vscode.Uri): Promise<string> =>
  new TextDecoder().decode(await vscode.workspace.fs.readFile(uri))

export const findOpen = (uri: vscode.Uri): vscode.TextDocument | undefined => {
  const key = uri.toString()
  return vscode.workspace.textDocuments.find((document) => document.uri.toString() === key)
}

/** Where a ruleset is looked for, and what the settings say. */
export type FindRulesetArgs = {
  uri: vscode.Uri
  setting: string
}

const RULESET = /^\.?spectral\.(ya?ml|json|m?js)$/

/** The ruleset of a document: the one in the settings, or the nearest one up to the workspace folder. */
export const findRuleset = async ({ uri, setting }: FindRulesetArgs): Promise<vscode.Uri | undefined> => {
  if (uri.scheme === 'untitled') return undefined
  const folder = vscode.workspace.getWorkspaceFolder(uri)?.uri
  if (setting) return setting.startsWith('/') ? uri.with({ path: setting }) : vscode.Uri.joinPath(folder ?? parentOf(uri), setting)
  return findUpwards({ folder: parentOf(uri), last: folder ?? parentOf(uri) })
}

const parentOf = (uri: vscode.Uri): vscode.Uri => vscode.Uri.joinPath(uri, '..')

/** The folder to look in, and the last one to look in. */
type FindUpwardsArgs = {
  folder: vscode.Uri
  last: vscode.Uri
}

const findUpwards = async ({ folder, last }: FindUpwardsArgs): Promise<vscode.Uri | undefined> => {
  const names = await vscode.workspace.fs.readDirectory(folder).then(
    (entries) => entries.map(([name]) => name).filter((name) => RULESET.test(name)),
    () => []
  )
  const [first] = names.toSorted()
  if (first) return vscode.Uri.joinPath(folder, first)
  if (folder.path === last.path || folder.path === '/' || !folder.path.startsWith(last.path)) return undefined
  return findUpwards({ folder: parentOf(folder), last })
}

export const isRulesetName = (uri: vscode.Uri): boolean => RULESET.test(uri.path.slice(uri.path.lastIndexOf('/') + 1))
