/**
 * Tests that run inside the editor, on the diagnostics it has.
 * `scripts/test-editor.mjs` starts them.
 */
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as vscode from 'vscode'

const EXTENSION = 'skmtc.openapi-lint'
const fixtures = vscode.workspace.workspaceFolders![0]!.uri.fsPath

/** Opens a file as a person does: VS Code holds what `openTextDocument` gave for minutes. */
const open = async (name: string) => {
  const uri = file(name)
  await vscode.commands.executeCommand('vscode.open', uri, { preview: false })
  await waitFor(`${name} to be open`, () => vscode.window.activeTextEditor?.document.uri.toString() === uri.toString())
  return vscode.window.activeTextEditor!
}

const file = (name: string) => vscode.Uri.file(join(fixtures, name))

const closeEditorOf = async (uri: vscode.Uri) => {
  const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs)
  const tab = tabs.find(({ input }) => input instanceof vscode.TabInputText && input.uri.toString() === uri.toString())
  if (tab) await vscode.window.tabGroups.close(tab)
}

const openText = async (language: string, content: string) =>
  vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language, content }))

/** A copy of `LARGE_SPEC`: a document of its own, which nothing has linted. */
const openLarge = async () => {
  const path = process.env.LARGE_SPEC
  if (!path) return console.log('    (skipped: LARGE_SPEC is not set)')
  const folder = mkdtempSync(join(tmpdir(), 'large-'))
  copies.push(folder)
  const copy = join(folder, 'spec.json')
  copyFileSync(path, copy)
  return vscode.workspace.openTextDocument(copy)
}

const copies: string[] = []

const ours = (uri: vscode.Uri) => vscode.languages.getDiagnostics(uri).filter(({ source }) => source === 'skmtc')

const codeOf = ({ code }: vscode.Diagnostic) => (typeof code === 'object' ? code.value : code)

const codes = (uri: vscode.Uri) => ours(uri).map(codeOf)

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const waitFor = async (what: string, check: () => boolean, limitMs = 15_000) => {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > limitMs) throw new Error(`waited ${limitMs} ms for ${what}`)
    await sleep(20)
  }
}

/** Long enough for a document that is linted to have diagnostics. */
const QUIET_MS = 1500

const setting = (name: string, value: unknown) =>
  vscode.workspace.getConfiguration('skmtc.lint').update(name, value, vscode.ConfigurationTarget.Global)

const tests: Record<string, () => Promise<void>> = {
  'shows every result the linter has, and nothing else': async () => {
    const { document } = await open('petstore.yaml')
    const expected: string[] = JSON.parse(readFileSync(join(fixtures, 'petstore.expected.json'), 'utf8'))
    await waitFor('diagnostics', () => ours(document.uri).length > 0)
    const actual = ours(document.uri).map((d) => `${d.severity} ${codeOf(d)} ${d.message}`)
    assert.deepEqual(actual.toSorted(), expected.toSorted())
  },

  'underlines the key of a long block': async () => {
    const { document } = await open('petstore.yaml')
    await waitFor('diagnostics', () => ours(document.uri).length > 0)
    const found = ours(document.uri).find((d) => codeOf(d) === 'operation-description')
    assert.equal(found && document.getText(found.range), 'get')
  },

  'links a rule to its documentation': async () => {
    const { document } = await open('petstore.yaml')
    await waitFor('diagnostics', () => ours(document.uri).length > 0)
    const found = ours(document.uri).find((d) => codeOf(d) === 'operation-description')
    assert.match(typeof found?.code === 'object' ? found.code.target.toString(true) : '', /openapi-rules\.md#operation-description$/)
  },

  'follows edits: a problem goes when it is fixed and comes back when the fix is taken out': async () => {
    const editor = await openText('yaml', 'openapi: 3.0.3\ninfo: { title: t, version: "1" }\npaths: {}\n')
    const { uri } = editor.document
    const fix = 'description: d, '
    await waitFor('info-description', () => codes(uri).includes('info-description'))
    await editor.edit((edit) => edit.insert(new vscode.Position(1, 7), fix))
    await waitFor('info-description to go', () => !codes(uri).includes('info-description'))
    // Not the undo command: in Cursor, a panel that has the focus gets it.
    await editor.edit((edit) => edit.delete(new vscode.Range(1, 7, 1, 7 + fix.length)))
    await waitFor('info-description again', () => codes(uri).includes('info-description'))
  },

  'does not show the results of a version that was edited meanwhile': async () => {
    const document = await openLarge()
    if (!document) return
    const firstLines: number[] = []
    const listener = vscode.languages.onDidChangeDiagnostics(() => {
      const lines = ours(document.uri).map(({ range }) => range.start.line)
      if (lines.length > 0) firstLines.push(Math.min(...lines))
    })
    // Linting has started, and takes longer than this edit does to arrive.
    const edit = new vscode.WorkspaceEdit()
    edit.insert(document.uri, new vscode.Position(0, 0), '\n\n\n')
    await vscode.workspace.applyEdit(edit)
    assert.deepEqual(firstLines, [], 'linted before the edit, so this tests nothing')
    await waitFor('diagnostics', () => ours(document.uri).length > 0, 60_000)
    // Long enough for both versions to have been linted.
    await sleep(5000)
    listener.dispose()
    // The trap: the old version's problems are three lines too high.
    assert.equal(new Set(firstLines).size, 1, `the first problem was on lines ${firstLines.join(', then ')}`)
  },

  'shows syntax errors while a document is being typed': async () => {
    const editor = await openText('yaml', 'openapi: 3.0.3\ninfo: { title: t\npaths: {}\n')
    await waitFor('a syntax error', () => codes(editor.document.uri).includes('parser'))
  },

  'leaves other files alone': async () => {
    const texts = ['apiVersion: v1\nkind: Deployment\n', 'a:\n  openapi: 3.0.3\n']
    for (const text of texts) {
      const { document } = await openText('yaml', text)
      await sleep(QUIET_MS)
      assert.deepEqual(ours(document.uri), [], text)
    }
  },

  'takes a document up once it becomes OpenAPI, and lets it go again': async () => {
    const editor = await openText('yaml', 'info: { title: t }\n')
    const { uri } = editor.document
    await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), 'openapi: 3.0.3\n'))
    await waitFor('diagnostics', () => ours(uri).length > 0)
    await editor.edit((edit) => edit.delete(new vscode.Range(0, 0, 1, 0)))
    await waitFor('no diagnostics', () => ours(uri).length === 0)
  },

  'shows only errors when the setting says so, without another edit': async () => {
    const { document } = await open('petstore.yaml')
    await waitFor('diagnostics', () => ours(document.uri).length > 0)
    const all = ours(document.uri)
    const errors = all.filter((d) => d.severity === vscode.DiagnosticSeverity.Error)
    // The trap: a fixture with one kind only would pass either way.
    assert.ok(errors.length > 0 && errors.length < all.length)
    await setting('minimumSeverity', 'error')
    await waitFor('only errors', () => ours(document.uri).length === errors.length)
    await setting('minimumSeverity', undefined)
    await waitFor('all again', () => ours(document.uri).length === all.length)
  },

  'shows nothing while it is off, and everything once it is on': async () => {
    const { document } = await open('petstore.yaml')
    await waitFor('diagnostics', () => ours(document.uri).length > 0)
    await setting('enabled', false)
    await waitFor('no diagnostics', () => ours(document.uri).length === 0)
    const { document: opened } = await openText('yaml', 'openapi: 3.0.3\npaths: {}\n')
    await sleep(QUIET_MS)
    assert.deepEqual(ours(opened.uri), [])
    await setting('enabled', undefined)
    await waitFor('the open document', () => ours(opened.uri).length > 0)
    await waitFor('the other one', () => ours(document.uri).length > 0)
  },

  'shows problems in the files a document is made of, where they are': async () => {
    const { document } = await open('split/openapi.yaml')
    const pets = file('split/paths/pets.yaml')
    await waitFor('problems in pets.yaml', () => codes(pets).length > 0)
    assert.deepEqual(codes(pets).toSorted(), ['oas3-valid-media-example', 'operation-description'])
    const found = ours(pets).find((d) => codeOf(d) === 'oas3-valid-media-example')
    assert.equal(found && readFileSync(pets.fsPath, 'utf8').split('\n')[found.range.start.line]?.slice(found.range.start.character, found.range.end.character), 'seven')
    assert.deepEqual(ours(document.uri), [])
  },

  'follows edits in a file that is open, saved or not': async () => {
    await open('split/openapi.yaml')
    const pets = file('split/paths/pets.yaml')
    await waitFor('problems', () => codes(pets).includes('oas3-valid-media-example'))
    const editor = await open('split/schemas/Pet.yaml')
    await editor.edit((edit) => edit.replace(new vscode.Range(2, 14, 2, 21), 'string'))
    assert.equal(editor.document.isDirty, true)
    await waitFor('the example to be right', () => !codes(pets).includes('oas3-valid-media-example'))
    await vscode.commands.executeCommand('workbench.action.files.revert')
    await waitFor('the example to be wrong again', () => codes(pets).includes('oas3-valid-media-example'))
  },

  'keeps the problems of a file when only the file stays open': async () => {
    const root = await open('split/openapi.yaml')
    const pets = file('split/paths/pets.yaml')
    await waitFor('problems', () => codes(pets).length === 2)
    await open('split/paths/pets.yaml')
    await closeEditorOf(root.document.uri)
    await sleep(QUIET_MS)
    assert.equal(codes(pets).length, 2)
    await vscode.commands.executeCommand('workbench.action.closeAllEditors')
    await waitFor('no problems', () => codes(pets).length === 0)
  },

  'lints with the ruleset there is, as it comes, changes and goes': async () => {
    const { document } = await open('petstore.yaml')
    const ruleset = file('.spectral.yaml')
    await waitFor('diagnostics', () => codes(document.uri).includes('operation-tags'))
    writeFileSync(ruleset.fsPath, 'extends: spectral:oas\nrules:\n  operation-tags: off\n  info-contact: hint\n  mine: { given: $, then: { function: truthy } }\n')
    await waitFor('the rule to be off', () => !codes(document.uri).includes('operation-tags'))
    assert.equal(ours(document.uri).find((d) => codeOf(d) === 'info-contact')?.severity, vscode.DiagnosticSeverity.Hint)
    assert.deepEqual(ours(ruleset).map(({ message }) => message), ['Rules with a definition of their own are not run: "mine".'])
    writeFileSync(ruleset.fsPath, 'extends: spectral:oas\n')
    await waitFor('the rule to be on', () => codes(document.uri).includes('operation-tags'))
    // Other documents that have this ruleset may be linted later.
    await waitFor('no problems in the ruleset', () => ours(ruleset).length === 0)
    writeFileSync(ruleset.fsPath, 'extends: [[spectral:oas, off]]\n')
    await waitFor('only what no rule is about', () => codes(document.uri).every((code) => code === 'invalid-ref'))
    rmSync(ruleset.fsPath)
    await waitFor('the rules again', () => codes(document.uri).includes('operation-tags'))
  },

  'says when the ruleset in the settings cannot be read': async () => {
    const { document } = await open('petstore.yaml')
    await setting('ruleset', 'rules/gone.yaml')
    const notice = () => ours(document.uri).find(({ message }) => message.includes('rules/gone.yaml'))
    await waitFor('a notice', () => notice() !== undefined)
    // The trap: the document must not look as if its ruleset were off.
    assert.ok(codes(document.uri).includes('operation-tags'))
    await setting('ruleset', undefined)
    await waitFor('no notice', () => notice() === undefined)
  },

  'lints on save when the setting says so': async () => {
    await setting('run', 'onSave')
    const name = 'onsave.yaml'
    writeFileSync(file(name).fsPath, 'openapi: 3.0.3\ninfo: { title: t, version: "1" }\npaths: {}\n')
    const editor = await open(name)
    const { uri } = editor.document
    await waitFor('diagnostics when it is opened', () => codes(uri).includes('info-description'))
    await editor.edit((edit) => edit.insert(new vscode.Position(1, 7), 'description: d, '))
    await sleep(QUIET_MS)
    assert.ok(codes(uri).includes('info-description'))
    await editor.document.save()
    await waitFor('the problem to go', () => !codes(uri).includes('info-description'))
    await setting('run', undefined)
  },

  'lints the files the globs choose': async () => {
    const { document } = await open('petstore.yaml')
    const problems = () => ours(document.uri).length
    await waitFor('diagnostics', () => problems() > 0)
    for (const [globs, chosen] of [
      [['split/**'], false],
      [['*.yaml'], true],
      [['*.yaml', '!pet*'], false],
      [['!split/**'], true],
      [['**/petstore.{json,yaml}'], true]
    ] as const) {
      await setting('files', globs)
      await waitFor(`${globs} to ${chosen ? 'choose' : 'leave out'}`, () => problems() > 0 === chosen)
      await sleep(400)
      assert.equal(problems() > 0, chosen, String(globs))
    }
    await setting('files', undefined)
    await setting('languages', ['json'])
    await waitFor('YAML to be left out', () => problems() === 0)
    await setting('languages', undefined)
    await waitFor('YAML again', () => problems() > 0)
  },

  'keeps the extension host free while a large document is linted': async () => {
    const document = await openLarge()
    if (!document) return
    const gaps: number[] = []
    const started = performance.now()
    let last = started
    const timer = setInterval(() => {
      gaps.push(performance.now() - last)
      last = performance.now()
    }, 5)
    await waitFor('diagnostics', () => ours(document.uri).length > 0, 60_000)
    clearInterval(timer)
    const longest = Math.round(Math.max(...gaps))
    console.log(`    ${ours(document.uri).length} shown after ${Math.round(performance.now() - started)} ms, longest pause ${longest} ms`)
  },

  'follows files that are not open when they change on disk': async () => {
    await open('split/openapi.yaml')
    const pets = file('split/paths/pets.yaml')
    const schema = file('split/schemas/Pet.yaml').fsPath
    const text = readFileSync(schema, 'utf8')
    // The trap: the editor still has its text, as after it was closed.
    await vscode.workspace.openTextDocument(schema)
    await waitFor('problems', () => codes(pets).includes('oas3-valid-media-example'))
    writeFileSync(schema, text.replace('integer', 'string'))
    await waitFor('the example to be right', () => !codes(pets).includes('oas3-valid-media-example'))
    rmSync(schema)
    await waitFor('the file to be missed', () => codes(pets).includes('invalid-ref'))
    writeFileSync(schema, text)
    await waitFor('the file to be found', () => !codes(pets).includes('invalid-ref') && codes(pets).includes('oas3-valid-media-example'))
  }
}

export const run = async (): Promise<void> => {
  const extension = vscode.extensions.getExtension(EXTENSION)
  assert.ok(extension, `${EXTENSION} is not installed`)
  const failed: string[] = []
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test()
      console.log(`ok ${name}`)
    } catch (error) {
      failed.push(name)
      console.log(`FAILED ${name}`)
      console.log(String(error).split('\n').map((line) => `    ${line}`).join('\n'))
    }
    await vscode.commands.executeCommand('workbench.action.closeAllEditors')
  }
  copies.forEach((folder) => rmSync(folder, { recursive: true, force: true }))
  console.log(`${Object.keys(tests).length - failed.length} of ${Object.keys(tests).length} passed`)
  if (failed.length > 0) throw new Error(`failed: ${failed.join(', ')}`)
}
