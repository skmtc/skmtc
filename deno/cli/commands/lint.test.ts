import { assert, assertEquals, assertStringIncludes } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import * as v from 'valibot'

// These tests run the CLI as a process: the exit code and the two streams
// are what a CI step and an agent read, and no unit test sees them.

const cliDir = fromFileUrl(new URL('..', import.meta.url))
const fixtures = join(cliDir, 'tests/fixtures/lint')

// Not on Windows: the golden files hold POSIX paths, as Spectral wrote them
// on macOS. Every other test here runs on Windows too.
const posixTest = (name: string, fn: () => Promise<void>) =>
  Deno.test({ name, ignore: Deno.build.os === 'windows', fn })

type Run = { code: number; stdout: string; stderr: string }

const runLint = async (args: string[], stdin?: string, cwd = fixtures): Promise<Run> => {
  const child = new Deno.Command(Deno.execPath(), {
    args: ['run', '--quiet', '--allow-all', '--config', join(cliDir, 'deno.json'), join(cliDir, 'mod.ts'), 'lint', ...args],
    cwd,
    stdin: stdin === undefined ? 'null' : 'piped',
    stdout: 'piped',
    stderr: 'piped',
    env: { NO_COLOR: '1' }
  }).spawn()

  if (stdin !== undefined) {
    const writer = child.stdin.getWriter()

    await writer.write(new TextEncoder().encode(stdin))
    await writer.close()
  }

  const { code, stdout, stderr } = await child.output()
  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

  return { code, stdout: decode(stdout), stderr: decode(stderr) }
}

const golden = async (format: string): Promise<string> =>
  (await Deno.readTextFile(join(fixtures, `api.${format}.golden`))).replaceAll('<DIR>', fixtures)

posixTest('skmtc lint exits 1 for a document with an error, and stdout is Spectral\'s output', async () => {
  const { code, stdout, stderr } = await runLint(['api.yaml'])

  assertEquals(code, 1)
  assertEquals(stdout, await golden('stylish'))
  // The note about the default ruleset is not a result, so it is not on stdout.
  assertStringIncludes(stderr, 'No ruleset file found')
})

Deno.test('skmtc lint exits 0 for a clean document and says so as Spectral does', async () => {
  const { code, stdout } = await runLint(['--quiet', '--format', 'json', 'clean.yaml'])

  assertEquals(code, 0)
  assertEquals(stdout, '[]')

  const loud = await runLint(['clean.yaml'])

  assertEquals(loud.stdout, "No results with a severity of 'error' found!\n")
})

posixTest('--fail-severity decides the exit code, not the results that are written', async () => {
  // clean.yaml has no results, so a document with only warnings is needed:
  // api.yaml without its two errors is not one. `-D` shows the difference.
  const hint = await runLint(['-q', '-f', 'text', '-F', 'hint', '-D', 'api.yaml'])
  const error = await runLint(['-q', '-f', 'text', '-F', 'error', '-D', 'api.yaml'])

  assertEquals([hint.code, error.code], [1, 1])
  assertEquals(hint.stdout, await golden('text'))
  assertEquals(error.stdout.split('\n').length, 2)
})

Deno.test('skmtc lint with no document exits 2 with a recipe, and does not wait for stdin', async () => {
  // The trap: Spectral reads stdin when it is not a terminal. A script that
  // forgets the argument would then wait, or lint an empty document.
  const { code, stdout, stderr } = await runLint([], 'openapi: 3.0.3\n')

  assertEquals(code, 2)
  assertEquals(stdout, '')
  assertStringIncludes(stderr, 'missing required argument: [documents...]')
})

Deno.test('the document - is stdin', async () => {
  const { code, stdout } = await runLint(
    ['-q', '-f', 'text', '-'],
    await Deno.readTextFile(join(fixtures, 'clean.yaml'))
  )

  assertEquals([code, stdout], [0, ''])
})

Deno.test('a format that is not ported exits 2 and names the formats that are', async () => {
  const { code, stderr } = await runLint(['-f', 'sarif', 'api.yaml'])

  assertEquals(code, 2)
  assertStringIncludes(stderr, 'Supported: stylish, json, text, github-actions')
})

Deno.test('--json prints one object with the report of each document', async () => {
  const { code, stdout } = await runLint(['--json', 'api.yaml', 'clean.yaml'])

  const report = v.parse(
    v.object({
      failed: v.boolean(),
      failSeverity: v.string(),
      ruleset: v.string(),
      counts: v.record(v.string(), v.number()),
      documents: v.array(
        v.object({
          source: v.string(),
          counts: v.record(v.string(), v.number()),
          rules: v.array(v.object({ code: v.string(), severity: v.string(), count: v.number() }))
        })
      )
    }),
    JSON.parse(stdout)
  )

  assertEquals(code, 1)
  assertEquals(report.failed, true)
  assertEquals(report.ruleset, 'spectral:oas')
  assertEquals(report.counts, { error: 2, warn: 9, info: 0, hint: 0 })
  assertEquals(
    report.documents.map(({ source }) => source),
    [join(fixtures, 'api.yaml'), join(fixtures, 'clean.yaml')]
  )
  // Errors first: the two rules with an error lead the first document.
  assertEquals(
    report.documents[0].rules.slice(0, 2).map(({ severity }) => severity),
    ['error', 'error']
  )
  assert(report.documents[1].rules.length === 0)
})

Deno.test('--json with --format exits 2: the two are different outputs', async () => {
  const { code, stderr } = await runLint(['--json', '-f', 'json', 'api.yaml'])

  assertEquals(code, 2)
  assertStringIncludes(stderr, '--json cannot be used with --format or --output')
})

Deno.test('an error after the lint ran exits 2, never 1', async () => {
  // The trap: clean.yaml has no problems. An exit of 1 for results that
  // cannot be written would tell a CI step that the document has errors.
  const { code, stderr } = await runLint(['-q', 'clean.yaml', '-o', join('no-such-folder', 'out.txt')])

  assertEquals(code, 2)
  assertStringIncludes(stderr, 'Error running skmtc lint')
})

const withWorkspace = async (source: string, run: (workspace: string) => Promise<void>) => {
  const workspace = await Deno.makeTempDir()
  const settings = join(workspace, '.skmtc', 'my-api', '.settings')

  await Deno.mkdir(settings, { recursive: true })
  await Deno.writeTextFile(join(settings, 'skmtc.config.json'), JSON.stringify({ settings: {}, source }))
  await Deno.copyFile(join(fixtures, 'clean.yaml'), join(workspace, 'clean.yaml'))

  await run(workspace)

  await Deno.remove(workspace, { recursive: true })
}

Deno.test('--project lints the schema source that the project stores', async () => {
  await withWorkspace('clean.yaml', async workspace => {
    const { code, stdout } = await runLint(['--project', 'my-api'], undefined, workspace)

    assertEquals([code, stdout], [0, "No results with a severity of 'error' found!\n"])
  })
})

Deno.test('--project with an empty source says how to store one', async () => {
  await withWorkspace('', async workspace => {
    // The trap: an empty source joined to the workspace is the workspace
    // folder, and the run would say that a glob matched no files.
    const { code, stderr } = await runLint(['--project', 'my-api'], undefined, workspace)

    assertEquals(code, 2)
    assertStringIncludes(stderr, 'project "my-api" stores no schema source')
    assertStringIncludes(stderr, 'skmtc generate my-api openapi.yaml --save')
  })
})
