// Runs the editor tests in VS Code, with a profile that is thrown away and no
// other extensions.
//
// usage: node scripts/test-editor.mjs [<VS Code or Cursor executable>] [<extension folder>]
// LARGE_SPEC names a large OpenAPI document in JSON, for the tests that need one.
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = fileURLToPath(new URL('..', import.meta.url))
const [editor = '/Applications/Visual Studio Code.app/Contents/MacOS/Electron', extension = here] = process.argv.slice(2)

await build({
  absWorkingDir: here,
  entryPoints: ['test/editor/run.ts'],
  outfile: 'dist/test/run.cjs',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['vscode']
})

const profile = mkdtempSync(join(tmpdir(), 'lint-'))
// Some tests write files.
const workspace = join(profile, 'workspace')
cpSync(`${here}test/fixtures`, workspace, { recursive: true })
const args = [
  `--user-data-dir=${profile}/user`,
  `--extensions-dir=${profile}/extensions`,
  '--disable-extensions',
  '--disable-workspace-trust',
  '--skip-welcome',
  '--skip-release-notes',
  '--disable-updates',
  '--disable-telemetry',
  `--extensionDevelopmentPath=${extension}`,
  `--extensionTestsPath=${here}dist/test/run.cjs`,
  workspace
]

// An editor started from another one's terminal would join that one.
const { ELECTRON_RUN_AS_NODE, VSCODE_IPC_HOOK_CLI, ...env } = process.env
const child = spawn(editor, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
const print = (chunk) => process.stdout.write(String(chunk).split('\n').filter((line) => /^\s*(ok|FAILED|\d+ of)/.test(line) || /^ {4}/.test(line)).map((line) => `${line}\n`).join(''))
child.stdout.on('data', print)
child.stderr.on('data', print)
child.on('exit', (code) => {
  rmSync(profile, { recursive: true, force: true })
  process.exit(code ?? 1)
})
