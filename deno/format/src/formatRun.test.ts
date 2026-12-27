import { assertEquals } from '@std/assert'
import type { FormatterConfig } from '@skmtc/core/FormatterConfig'
import type { Sidecar } from '@skmtc/core/Anchors/sidecar'
import type { ManifestContent } from '@skmtc/core/Manifest'
import { formatRun, type RunFiles } from '@/src/formatRun.ts'
import { localFormatter } from '@/src/localFormatter.ts'
import { remoteFormatter } from '@/src/remoteFormatter.ts'
import { toFormatHandler } from '@/src/toFormatHandler.ts'
import type { Formatter, LanguageFormatter } from '@/src/types.ts'
import { go } from '@/src/go.ts'
import { typescript } from '@/src/typescript.ts'

const raw = `export type A = {id: string}\nexport type B = A`

const toManifest = (files: Record<string, string>): ManifestContent => ({
  deploymentId: 'd',
  traceId: 't',
  spanId: 's',
  files: Object.fromEntries(
    Object.entries(files).map(([path, content]) => [
      path,
      { destinationPath: `@/${path}`, lines: content.split('\n').length, characters: content.length }
    ])
  ),
  previews: {},
  results: {},
  parseIssues: [],
  startAt: 0,
  endAt: 1
})

/** A sidecar with one row for each of `texts`, each with a producer of its own. */
const toSidecar = (content: string, texts: string[]): Sidecar => ({
  v: 2,
  f: '@/a.ts',
  src: 'oas',
  parser: 'none',
  R: [],
  G: [],
  S: [],
  V: [],
  L: [],
  P: [],
  A: texts.map(text => {
    const from = content.indexOf(text)
    return [0, 0, 0, 0, 0, from, from + text.length]
  }),
  N: texts,
  An: texts.map((_, index) => index)
})

const toRun = (artifacts: Record<string, string>, sidecars?: RunFiles['sidecars']): RunFiles => ({
  artifacts,
  manifest: toManifest(artifacts),
  sidecars
})

const toTexts = (sidecar: Sidecar | undefined, content: string): string[] =>
  (sidecar?.A ?? []).map(([, , , , , from, to]) => content.slice(from, to))

Deno.test('formatRun - the file, its sidecar and its manifest sizes change together', async () => {
  const sidecar = toSidecar(raw, ['export type A = {id: string}', '\n', 'export type B = A'])
  const run = toRun({ 'a.ts': raw }, { 'a.ts': sidecar })

  const result = await formatRun({ formatter: localFormatter([typescript()]), run })

  const content = `export type A = { id: string };\nexport type B = A;\n`
  assertEquals(result.artifacts, { 'a.ts': content })
  assertEquals(result.manifest.files['a.ts'].characters, content.length)
  assertEquals(result.manifest.files['a.ts'].lines, 3)

  // The row of the newline is gone, and its producer with it.
  const moved = result.sidecars?.['a.ts']
  assertEquals(toTexts(moved, content), ['export type A = { id: string }', 'export type B = A'])
  assertEquals(moved?.An, [0, 2])

  // The run that came in is as it was.
  assertEquals(run.artifacts, { 'a.ts': raw })
  assertEquals(run.manifest.files['a.ts'].characters, raw.length)
})

Deno.test('formatRun - a file that cannot be read stays as it is, and the others are formatted', async () => {
  const run = toRun({ 'bad.ts': 'const = = (', 'good.ts': 'const a=1', 'notes.md': 'a  b' })

  const result = await formatRun({ formatter: localFormatter([typescript()]), run })

  assertEquals(result.artifacts, {
    'bad.ts': 'const = = (',
    'good.ts': 'const a = 1;\n',
    'notes.md': 'a  b'
  })
  assertEquals(result.warnings.map(({ path }) => path), ['bad.ts'])
})

Deno.test('localFormatter - loads only the languages that the run has, one time', async () => {
  const loads: string[] = []
  const toCounted = (extension: string): LanguageFormatter => ({
    name: extension === '.go' ? 'gofmt' : 'oxfmt',
    extensions: [extension],
    load: () => {
      loads.push(extension)
      return Promise.resolve(({ content }) => content.trim())
    }
  })
  const formatter = localFormatter([toCounted('.ts'), toCounted('.go')])

  await formatter({ files: { 'a.ts': ' a ', 'b.ts': ' b ' } })
  await formatter({ files: { 'c.ts': ' c ' } })

  assertEquals(loads, ['.ts'])
})

Deno.test('localFormatter - a language that fails to load is tried again on the next run', async () => {
  let isDown = true
  const formatter = localFormatter([{
    name: 'oxfmt',
    extensions: ['.ts'],
    load: () =>
      isDown
        ? Promise.reject(new Error('no memory'))
        : Promise.resolve(({ content }) => content.trim())
  }])

  const failed = await formatter({ files: { 'a.ts': ' a ' } })
  isDown = false
  const formatted = await formatter({ files: { 'a.ts': ' a ' } })

  assertEquals(failed.files, {})
  assertEquals(failed.warnings.length, 1)
  assertEquals(formatted, { files: { 'a.ts': 'a' }, warnings: [] })
})

Deno.test('remoteFormatter - gives the same result as the formatter of its server', async () => {
  const local = localFormatter([typescript(), go()])
  const remote = remoteFormatter({ url: 'http://format.test/', fetch: toFormatHandler(local) })
  const artifacts = { 'a.ts': raw, 'a.go': 'package a\nvar  x  int', 'bad.ts': 'const = = (' }
  const run = toRun(artifacts, { 'a.ts': toSidecar(raw, ['export type B = A']) })

  const fromLocal = await formatRun({ formatter: local, run })
  const fromRemote = await formatRun({ formatter: remote, run })

  assertEquals(fromRemote, fromLocal)
})

// Formatting must never cost the caller the code it asked for.
Deno.test('remoteFormatter - a server that fails leaves every file as it is', async () => {
  const run = toRun({ 'a.ts': raw })
  const answers: (() => Promise<Response>)[] = [
    () => Promise.reject(new Error('connection refused')),
    () => Promise.resolve(new Response('no', { status: 503 })),
    () => Promise.resolve(new Response('not json')),
    () => Promise.resolve(Response.json({ files: { 'a.ts': 1 }, warnings: [] }))
  ]

  for (const answer of answers) {
    const formatter = remoteFormatter({ url: 'http://format.test/', fetch: answer })
    const result = await formatRun({ formatter, run })

    assertEquals(result.artifacts, run.artifacts)
    assertEquals(result.warnings.length, 1)
  }
})

Deno.test('remoteFormatter - splits a large run into requests of a limited size', async () => {
  const sizes: number[] = []
  const handler = toFormatHandler(({ files }) => {
    sizes.push(Object.keys(files).length)
    return Promise.resolve({ files: {}, warnings: [] })
  })
  const formatter = remoteFormatter({ url: 'http://format.test/', fetch: handler })
  const large = 'x'.repeat(3 * 1024 * 1024)

  await formatter({ files: { 'a.ts': large, 'b.ts': large, 'c.ts': 'c' } })
  await formatter({ files: {} })

  assertEquals(sizes, [1, 2])
})

Deno.test('toFormatHandler - refuses what is not a format request', async () => {
  const handler = toFormatHandler(localFormatter([typescript()]))
  const url = 'http://format.test/'

  const get = await handler(new Request(url))
  const empty = await handler(new Request(url, { method: 'POST' }))
  const wrong = await handler(new Request(url, { method: 'POST', body: '{"files":[1]}' }))

  assertEquals([get.status, empty.status, wrong.status], [405, 400, 400])
})

Deno.test('formatRun - a file that was not sent is ignored, also one named like an Object method', async () => {
  const run = toRun({ 'a.ts': raw })
  const formatter: Formatter = () =>
    Promise.resolve({ files: { toString: 'x', 'other.ts': 'x' }, warnings: [] })

  const result = await formatRun({ formatter, run: { ...run, sidecars: {} } })

  assertEquals(result.artifacts, run.artifacts)
})

Deno.test('formatRun - a formatter that throws at once is a warning too', async () => {
  const run = toRun({ 'a.ts': raw })
  const formatter: Formatter = () => {
    throw new Error('down')
  }

  const result = await formatRun({ formatter, run })

  assertEquals(result.artifacts, run.artifacts)
  assertEquals(result.warnings, [{ message: 'Could not format: down' }])
})

Deno.test('formatRun - a config picks the formatters and their options, also over HTTP', async () => {
  const local = localFormatter([typescript(), go()])
  const remote = remoteFormatter({ url: 'http://format.test/', fetch: toFormatHandler(local) })
  const run = toRun({ 'a.ts': 'const a = "b"', 'a.go': 'package a\nvar  x  int' })
  const config: FormatterConfig[] = [{ formatter: 'oxfmt', singleQuote: true }, { formatter: 'ruff' }]

  for (const formatter of [local, remote]) {
    const result = await formatRun({ formatter, run, config })

    assertEquals(result.artifacts, { 'a.ts': `const a = 'b';\n`, 'a.go': run.artifacts['a.go'] })
    assertEquals(result.warnings, [{ message: 'This host does not have the formatter ruff' }])
  }
})

Deno.test('formatRun - include and exclude pick the files, and the first item that takes a file is used', async () => {
  const local = localFormatter([typescript(), go()])
  const remote = remoteFormatter({ url: 'http://format.test/', fetch: toFormatHandler(local) })
  const raw = 'a( "b" )'
  const run = toRun({
    'packages/app/a.ts': raw,
    'packages/app/legacy/a.ts': raw,
    'packages/sdk/deep/a.ts': raw,
    'packages/sdk/a.tsx': raw,
    'packages/other.ts': raw
  })
  const config: FormatterConfig[] = [
    { formatter: 'oxfmt', include: ['packages/app/**'], exclude: ['**/legacy/**'], singleQuote: true },
    { formatter: 'oxfmt', include: ['packages/{app,sdk}/**/*.ts'], exclude: ['packages/app/**'], semi: false },
    { formatter: 'oxfmt', include: ['packages/*.ts'] }
  ]

  for (const formatter of [local, remote]) {
    const result = await formatRun({ formatter, run, config })

    assertEquals(result.artifacts, {
      'packages/app/a.ts': `a('b');\n`,
      'packages/app/legacy/a.ts': raw,
      'packages/sdk/deep/a.ts': `a("b")\n`,
      'packages/sdk/a.tsx': raw,
      'packages/other.ts': `a("b");\n`
    })
    assertEquals(result.warnings, [])
  }
})

Deno.test('formatRun - warns about an include glob that matches no file', async () => {
  const formatter = localFormatter([typescript()])
  const config: FormatterConfig[] = [
    { formatter: 'oxfmt', include: ['types/**', 'out/types/**'], exclude: ['nothing/**'] }
  ]

  const result = await formatRun({ formatter, run: toRun({ 'out/types/a.ts': 'a( )' }), config })
  assertEquals(result.artifacts, { 'out/types/a.ts': 'a();\n' })
  assertEquals(result.warnings, [{
    message: '"types/**" in "include" of oxfmt matches no file. ' +
      'A path starts at the folder that has .skmtc, such as "out/types/a.ts"'
  }])

  const empty = await formatRun({ formatter, run: toRun({}), config })
  assertEquals(empty.warnings, [])
})

Deno.test('formatRun - a folder with brackets in its name matches as [[]name]', async () => {
  const result = await formatRun({
    formatter: localFormatter([typescript()]),
    run: toRun({ 'app/[id]/a.ts': 'a( )', 'app/i/a.ts': 'a( )' }),
    config: [{ formatter: 'oxfmt', include: ['app/[[]id]/**'] }]
  })

  assertEquals(result.artifacts, { 'app/[id]/a.ts': 'a();\n', 'app/i/a.ts': 'a( )' })
})
