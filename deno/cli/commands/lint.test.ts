import { assert, assertEquals, assertStringIncludes } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import * as v from 'valibot'

// These tests run the CLI as a process: the exit code and the two streams
// are what a CI step and an agent read, and no unit test sees them.

const cliDir = fromFileUrl(new URL('..', import.meta.url))
const fixtures = join(cliDir, 'tests/fixtures/lint')

// Not on Windows: the golden files hold POSIX paths, as Spectral wrote them
// on macOS. `skmtc lint` is not yet tested on Windows.
const test = (name: string, fn: () => Promise<void>) =>
  Deno.test({ name, ignore: Deno.build.os === 'windows', fn })

type Run = { code: number; stdout: string; stderr: string }

const runLint = async (args: string[], stdin?: string): Promise<Run> => {
  const child = new Deno.Command(Deno.execPath(), {
    args: ['run', '--allow-all', '--config', join(cliDir, 'deno.json'), join(cliDir, 'mod.ts'), 'lint', ...args],
    cwd: fixtures,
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

test('skmtc lint exits 1 for a document with an error, and stdout is Spectral\'s output', async () => {
  const { code, stdout, stderr } = await runLint(['api.yaml'])

  assertEquals(code, 1)
  assertEquals(stdout, await golden('stylish'))
  // The note about the default ruleset is not a result, so it is not on stdout.
  assertStringIncludes(stderr, 'No ruleset file found')
})

test('skmtc lint exits 0 for a clean document and says so as Spectral does', async () => {
  const { code, stdout } = await runLint(['--quiet', '--format', 'json', 'clean.yaml'])

  assertEquals(code, 0)
  assertEquals(stdout, '[]')

  const loud = await runLint(['clean.yaml'])

  assertEquals(loud.stdout, "No results with a severity of 'error' found!\n")
})

test('--fail-severity decides the exit code, not the results that are written', async () => {
  // clean.yaml has no results, so a document with only warnings is needed:
  // api.yaml without its two errors is not one. `-D` shows the difference.
  const hint = await runLint(['-q', '-f', 'text', '-F', 'hint', '-D', 'api.yaml'])
  const error = await runLint(['-q', '-f', 'text', '-F', 'error', '-D', 'api.yaml'])

  assertEquals([hint.code, error.code], [1, 1])
  assertEquals(hint.stdout, await golden('text'))
  assertEquals(error.stdout.split('\n').length, 2)
})

test('skmtc lint with no document exits 2 with a recipe, and does not wait for stdin', async () => {
  // The trap: Spectral reads stdin when it is not a terminal. A script that
  // forgets the argument would then wait, or lint an empty document.
  const { code, stdout, stderr } = await runLint([], 'openapi: 3.0.3\n')

  assertEquals(code, 2)
  assertEquals(stdout, '')
  assertStringIncludes(stderr, 'missing required argument: [documents...]')
})

test('the document - is stdin', async () => {
  const { code, stdout } = await runLint(
    ['-q', '-f', 'text', '-'],
    await Deno.readTextFile(join(fixtures, 'clean.yaml'))
  )

  assertEquals([code, stdout], [0, ''])
})

test('a format that is not ported exits 2 and names the formats that are', async () => {
  const { code, stderr } = await runLint(['-f', 'sarif', 'api.yaml'])

  assertEquals(code, 2)
  assertStringIncludes(stderr, 'Supported: stylish, json, text, github-actions')
})

test('--json prints one object with the report of each document', async () => {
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

test('--json with --format exits 2: the two are different outputs', async () => {
  const { code, stderr } = await runLint(['--json', '-f', 'json', 'api.yaml'])

  assertEquals(code, 2)
  assertStringIncludes(stderr, '--json cannot be used with --format or --output')
})
