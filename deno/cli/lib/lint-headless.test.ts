import { assert, assertEquals, assertRejects } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import { formatLintResults } from '@/lib/lint-format.ts'
import {
  BUILT_IN_RULESET,
  LintError,
  lintHeadless,
  type LintHeadlessArgs
} from '@/lib/lint-headless.ts'
import { LINT_FORMATS } from '@/lib/lint-types.ts'

// The documents in `tests/fixtures/lint`. The `.golden` files there are what
// `spectral lint` 6.17.1 wrote for `api.yaml` with `-r oas.ruleset.yaml`, one
// for each format, with the folder replaced by `<DIR>`.
const fixtures = fromFileUrl(new URL('../tests/fixtures/lint', import.meta.url))

// Not on Windows: the golden files hold POSIX paths, as Spectral wrote them
// on macOS. Every other test here runs on Windows too.
const posixTest = (name: string, fn: () => Promise<void>) =>
  Deno.test({ name, ignore: Deno.build.os === 'windows', fn })

const lint = (args: Partial<LintHeadlessArgs> & { notes?: string[] } = {}) =>
  lintHeadless({
    documents: ['api.yaml'],
    ruleset: undefined,
    cwd: fixtures,
    encoding: 'utf8',
    stdinFilepath: undefined,
    failOnUnmatchedGlobs: false,
    ignoreUnknownFormat: false,
    verbose: false,
    readStdin: () => Promise.resolve(new Uint8Array()),
    note: line => args.notes?.push(line),
    ...args
  })

for (const format of LINT_FORMATS) {
  posixTest(`skmtc lint --format ${format} writes what spectral lint writes`, async () => {
    const run = await lint()

    const written = formatLintResults(format, {
      results: run.documents.flatMap(({ results }) => results),
      color: false,
      cwd: fixtures
    })

    // The trap: the linter gives its results rule by rule, and Spectral sorts
    // them by file and position. The golden files hold Spectral's order.
    const golden = await Deno.readTextFile(join(fixtures, `api.${format}.golden`))

    assertEquals(written.replaceAll(fixtures, '<DIR>'), golden)
  })
}

posixTest('a document with a byte order mark has Spectral\'s positions', async () => {
  const run = await lint({ documents: ['bom.yaml'], ruleset: 'oas.ruleset.yaml' })

  const written = formatLintResults('text', {
    results: run.documents.flatMap(({ results }) => results),
    color: false,
    cwd: fixtures
  })

  // The trap: TextDecoder removes the mark by default. Spectral keeps it in
  // the text that its line map is made from, so every position after the
  // first line would then be one character late.
  assertEquals(
    written.replaceAll(fixtures, '<DIR>'),
    (await Deno.readTextFile(join(fixtures, 'bom.text.golden'))).trimEnd()
  )
})

Deno.test('a $ref to another file is followed, and its problems name that file', async () => {
  const [document] = (await lint()).documents

  assertEquals(document.files, [join(fixtures, 'api.yaml'), join(fixtures, 'parts/pet.yaml')])

  const inPart = document.results.filter(({ source }) => source === join(fixtures, 'parts/pet.yaml'))

  assertEquals(
    inPart.map(({ code }) => code),
    ['oas3-valid-schema-example']
  )
})

Deno.test('with no ruleset file the recommended rules run, and a note says so', async () => {
  const notes: string[] = []
  const run = await lint({ notes })

  // Spectral stops here with "No ruleset has been found". Skmtc has a default.
  assertEquals(run.ruleset, BUILT_IN_RULESET)
  assertEquals(notes, [
    'No ruleset file found: linting with the recommended rules of spectral:oas.'
  ])
  assert(run.documents[0].results.length > 0)
})

Deno.test('a .spectral.yaml in the current folder is the ruleset, as in Spectral', async () => {
  const cwd = await Deno.makeTempDir()

  await Deno.writeTextFile(
    join(cwd, '.spectral.yaml'),
    'extends: ["spectral:oas"]\nrules:\n  info-contact: off\n'
  )

  const notes: string[] = []
  const run = await lint({ cwd, documents: [join(fixtures, 'api.yaml')], notes })
  const codes = run.documents[0].results.map(({ code }) => code)

  assertEquals(run.ruleset, join(cwd, '.spectral.yaml'))
  assertEquals(notes, [])
  assert(!codes.includes('info-contact'))
  assert(codes.includes('info-description'))

  await Deno.remove(cwd, { recursive: true })
})

Deno.test('a ruleset that extends skmtc:edge-cases runs the edge case rules', async () => {
  const cwd = await Deno.makeTempDir()
  const ruleset = join(cwd, 'edge-cases.yaml')
  const document = join(cwd, 'openapi.json')

  await Deno.writeTextFile(ruleset, 'extends: [[spectral:oas, off], skmtc:edge-cases]\nrules:\n  skmtc-callbacks: off\n')
  await Deno.writeTextFile(
    document,
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Cake shop', version: '1.0.0' },
      paths: {
        '/cakes': {
          get: { responses: { '200': { description: 'ok' } }, callbacks: {} }
        }
      },
      components: {
        schemas: {
          Cake: { type: 'string', not: { type: 'string', enum: ['pie'] } },
          Slices: { type: 'integer', default: 'eight' }
        }
      }
    })
  )

  const run = await lint({ ruleset, documents: [document] })
  const results = run.documents[0].results.map(({ code, severity, path }) => `${severity} ${code} ${path.join('/')}`)

  // The rule that the ruleset turns off gives no result for `callbacks`.
  assertEquals(results, [
    '0 skmtc-not components/schemas/Cake/not',
    '1 skmtc-default-type-mismatch components/schemas/Slices/default'
  ])

  await Deno.remove(cwd, { recursive: true })
})

Deno.test('without the ruleset no edge case rule runs', async () => {
  const run = await lint()

  assert(run.documents[0].results.every(({ code }) => !code.startsWith('skmtc-')))
})

Deno.test('a ruleset with a rule of its own stops the lint', async () => {
  const cwd = await Deno.makeTempDir()
  const ruleset = join(cwd, 'own.yaml')

  await Deno.writeTextFile(
    ruleset,
    'extends: ["spectral:oas"]\nrules:\n  my-rule:\n    given: $\n    then: {function: truthy}\n'
  )

  // The trap: the linter can lint without "my-rule" and give results. A lint
  // that then passes would say that a rule ran which did not.
  const error = await assertRejects(() => lint({ ruleset }), LintError)

  assert(error.message.includes('own.yaml:2: Rules with a definition of their own are not run: "my-rule".'))

  await Deno.remove(cwd, { recursive: true })
})

Deno.test('a ruleset from a URL is refused before anything is fetched', async () => {
  await assertRejects(
    () => lint({ ruleset: 'https://example.com/ruleset.yaml' }),
    LintError,
    'A ruleset from a URL is not supported'
  )
})

Deno.test('documents are linted in sorted order, and stdin comes last', async () => {
  const run = await lint({
    documents: ['-', 'clean.yaml', '*.yaml'],
    ruleset: 'oas.ruleset.yaml',
    readStdin: async () => await Deno.readFile(join(fixtures, 'clean.yaml'))
  })

  // `*.yaml` also matches clean.yaml and the ruleset: each file is linted once.
  assertEquals(
    run.documents.map(({ source }) => source),
    [
      join(fixtures, 'api.yaml'),
      join(fixtures, 'bom.yaml'),
      join(fixtures, 'clean.yaml'),
      join(fixtures, 'oas.ruleset.yaml'),
      '<STDIN>'
    ]
  )
  assertEquals(run.documents[2].results, [])
  assertEquals(run.documents[4].results, [])
})

Deno.test('a document that is not OpenAPI has one warning, which --ignore-unknown-format leaves out', async () => {
  const codes = async (ignoreUnknownFormat: boolean) =>
    (await lint({ documents: ['oas.ruleset.yaml'], ignoreUnknownFormat })).documents[0].results.map(
      ({ code }) => code
    )

  assertEquals(await codes(false), ['unrecognized-format'])
  assertEquals(await codes(true), [])
})

Deno.test('--stdin-filepath names the document, and its $refs are read from there', async () => {
  const run = await lint({
    documents: ['-'],
    stdinFilepath: 'from-stdin.yaml',
    readStdin: async () => await Deno.readFile(join(fixtures, 'api.yaml'))
  })

  assertEquals(run.documents[0].files, [
    join(fixtures, 'from-stdin.yaml'),
    join(fixtures, 'parts/pet.yaml')
  ])
})

Deno.test('a glob that matches nothing is a note, or an error with --fail-on-unmatched-globs', async () => {
  const notes: string[] = []

  await lint({ documents: ['api.yaml', 'none-*.yaml'], ruleset: 'oas.ruleset.yaml', notes })

  assertEquals(notes, ['Glob pattern `none-*.yaml` did not match any files'])

  await assertRejects(
    () => lint({ documents: ['api.yaml', 'none-*.yaml'], failOnUnmatchedGlobs: true }),
    LintError,
    'Unmatched glob patterns: `none-*.yaml`'
  )
})

Deno.test('no document to lint is an error, not a pass', async () => {
  await assertRejects(() => lint({ documents: ['none-*.yaml'] }), LintError, 'No files found to lint')
})
