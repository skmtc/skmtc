import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { stringToSchema } from '@skmtc/convert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import { parse as parseYaml } from '@std/yaml/parse'
import * as v from 'valibot'
import {
  applyOverlays,
  applyOverlaysStrict,
  OverlayError,
  toOverlayNotes
} from '@/lib/overlay-headless.ts'

// The fixtures of `@skmtc/openapi-overlays`, which are those of the tests of
// openapi-overlays-js: a document, an overlay, and the document that the
// overlay must give.
const fixtures = fromFileUrl(new URL('../../openapi-overlays/fixtures', import.meta.url))

// Overlays of the CLI's own tests. A source that is an absolute path does
// not start at `baseDir`.
const noChange = fromFileUrl(new URL('../overlays/fixtures/no-change.yaml', import.meta.url))
const updateString = fromFileUrl(new URL('../overlays/fixtures/update-string.yaml', import.meta.url))

const read = (folder: string, name: string): Promise<string> =>
  Deno.readTextFile(join(fixtures, folder, `${name}.yaml`))

const apply = async (openapi: string, ...overlays: string[]) =>
  applyOverlays({
    document: await read('openapi', openapi),
    sources: overlays.map(overlay => `overlays/${overlay}.yaml`),
    baseDir: fixtures
  })

const cases = [
  { name: 'remove, wildcard and append', openapi: 'petstore', overlay: 'overlay', expected: 'output1' },
  {
    name: 'add a description and update a summary',
    openapi: 'town',
    overlay: 'building-description',
    expected: 'town-building-description'
  },
  { name: 'update the root', openapi: 'town', overlay: 'update-root', expected: 'town-root-updated' },
  { name: 'remove an example', openapi: 'town', overlay: 'remove-example', expected: 'town-remove-example' },
  {
    name: 'remove properties with a filter',
    openapi: 'town',
    overlay: 'remove-properties',
    expected: 'town-remove-properties'
  },
  {
    name: 'remove every description',
    openapi: 'town',
    overlay: 'remove-descriptions',
    expected: 'town-remove-descriptions'
  },
  {
    name: 'remove an item of an array',
    openapi: 'openapi-with-servers',
    overlay: 'remove-server',
    expected: 'one-less-server'
  },
  {
    name: 'remove every response that matches',
    openapi: 'responses',
    overlay: 'remove-responses',
    expected: 'remove-responses'
  },
  // These change nothing, and say why in the report.
  { name: 'an update of a string', openapi: 'immutable', overlay: 'immutable', expected: 'immutable' },
  {
    name: 'a target that is not a JSONPath',
    openapi: 'not-jsonpath',
    overlay: 'not-jsonpath',
    expected: 'not-jsonpath'
  },
  {
    name: 'a document that is not an overlay',
    openapi: 'not-overlay',
    overlay: 'not-overlay',
    expected: 'not-overlay'
  }
]

for (const { name, openapi, overlay, expected } of cases) {
  Deno.test(`applyOverlays gives the document of openapi-overlays-js: ${name}`, async () => {
    const { json } = await apply(openapi, overlay)

    assertEquals(JSON.parse(json), parseYaml(await read('expected', expected)))
  })
}

Deno.test('applyOverlays applies each overlay to the result of the one before it', async () => {
  const { json, overlays } = await apply('town', 'building-description', 'remove-descriptions')
  const document = JSON.parse(json)

  // The second overlay removes the description that the first one added.
  assertEquals(JSON.stringify(document).includes('"description"'), false)
  assertEquals(
    overlays.map(({ source }) => source),
    ['overlays/building-description.yaml', 'overlays/remove-descriptions.yaml']
  )
})

Deno.test('applyOverlays reports an action that fails and a target with no match', async () => {
  const dir = await Deno.makeTempDir()

  await Deno.writeTextFile(
    join(dir, 'overlay.json'),
    JSON.stringify({
      overlay: '1.0.0',
      info: { title: 'T', version: '1' },
      actions: [
        { target: '$.info.title', update: { a: 1 } },
        { target: '$.components.schemas.Gone', remove: true },
        { target: '$.info', update: { 'x-ok': true } }
      ]
    })
  )

  const { json, overlays } = await applyOverlays({
    document: '{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{}}',
    sources: ['overlay.json'],
    baseDir: dir
  })

  assertEquals(JSON.parse(json).info, { title: 'T', version: '1', 'x-ok': true })
  assertEquals(toOverlayNotes(overlays), {
    errors: ['overlay.json: $.info.title: Cannot apply an update to a value that is not an object or an array. An Overlay 1.1 or later can'],
    warnings: ['overlay.json: the target $.components.schemas.Gone matched nothing']
  })

  await Deno.remove(dir, { recursive: true })
})

Deno.test('applyOverlays applies an Overlay 1.2: copy, a reusable action, and an update of a string', async () => {
  const dir = await Deno.makeTempDir()

  await Deno.writeTextFile(
    join(dir, 'overlay.json'),
    JSON.stringify({
      overlay: '1.2.0',
      info: { title: 'T', version: '1.0.0' },
      components: { actions: { internal: { fields: { update: { 'x-internal': true } } } } },
      actions: [
        { target: '$.paths', update: { '/cats': {} } },
        { target: "$.paths['/cats']", copy: "$.paths['/pets']" },
        { $ref: '#/components/actions/internal', target: '$.paths.*.get' },
        { target: '$.info.title', update: 'Cats' },
        { target: "$.paths[?match(@.get.operationId, 'list.*')].get.operationId", update: 'list' },
        { target: '$.info', update: { a: 1 }, copy: '$.paths' }
      ]
    })
  )

  const { json, overlays } = await applyOverlays({
    document: '{"openapi":"3.2.0","info":{"title":"T","version":"1"},"paths":{"/pets":{"get":{"operationId":"listPets"}}}}',
    sources: ['overlay.json'],
    baseDir: dir
  })

  const get = { operationId: 'list', 'x-internal': true }

  assertEquals(JSON.parse(json), {
    openapi: '3.2.0',
    info: { title: 'Cats', version: '1' },
    paths: { '/pets': { get }, '/cats': { get } }
  })
  assertEquals(toOverlayNotes(overlays), {
    errors: [],
    warnings: ['overlay.json: $.info: The action has both `update` and `copy`, so it changes nothing. Give one of the two.']
  })

  await Deno.remove(dir, { recursive: true })
})

Deno.test('applyOverlays changes the member that JSON.parse keeps when a key is there twice', async () => {
  const dir = await Deno.makeTempDir()
  const document = '{"info":{"title":"A"},"paths":{},"info":{"title":"B"}}'

  await Deno.writeTextFile(
    join(dir, 'tag.json'),
    JSON.stringify({ overlay: '1.0.0',
      info: { title: 'T', version: '1' }, actions: [{ target: '$.info', update: { 'x-tag': 1 } }] })
  )

  const { json } = await applyOverlays({ document, sources: ['tag.json'], baseDir: dir })

  assertEquals(JSON.parse(json), { ...JSON.parse(document), info: { title: 'B', 'x-tag': 1 } })

  await Deno.remove(dir, { recursive: true })
})

Deno.test('applyOverlays reports a removal of the root as an action that fails', async () => {
  const dir = await Deno.makeTempDir()

  await Deno.writeTextFile(
    join(dir, 'root.json'),
    JSON.stringify({ overlay: '1.0.0',
      info: { title: 'T', version: '1' }, actions: [{ target: '$', remove: true }] })
  )

  const { json, overlays } = await applyOverlays({
    document: '{"openapi":"3.1.0"}',
    sources: ['root.json'],
    baseDir: dir
  })

  assertEquals(json, '{"openapi":"3.1.0"}')
  assertEquals(toOverlayNotes(overlays).errors, ['root.json: $: Cannot remove the root of the document'])

  await Deno.remove(dir, { recursive: true })
})

Deno.test('applyOverlays writes JSON with lines for an indent', async () => {
  const { json } = await applyOverlays({
    document: 'openapi: 3.1.0\ninfo:\n  title: T\n',
    sources: [noChange],
    baseDir: fixtures,
    indent: 2
  })

  assertEquals(json, '{\n  "openapi": "3.1.0",\n  "info": {\n    "title": "T"\n  }\n}')
})

Deno.test('applyOverlays reads a YAML document whose response codes have no quotes', async () => {
  const { json } = await applyOverlays({
    document: 'openapi: 3.1.0\npaths:\n  /pets:\n    get:\n      responses:\n        200:\n          description: ok\n',
    sources: [noChange],
    baseDir: fixtures
  })

  assertEquals(JSON.parse(json).paths['/pets'].get.responses, { '200': { description: 'ok' } })
})

Deno.test('applyOverlays stops for a YAML document that a run with no overlays cannot read', async () => {
  await assertRejects(
    () => applyOverlays({ document: 'a: 1\nb: 2\na: 3\n', sources: [noChange], baseDir: fixtures }),
    OverlayError,
    'the document cannot be read'
  )
})

// Values that YAML parsers do not agree on: a key that a merge key also
// brings, a number that only YAML 1.2 has, and `yes`.
const yamlDocument = [
  'openapi: 3.1.0',
  'info: { title: T, version: 1.0 }',
  'x-base: &base { a: 1, b: 2 }',
  'x-use: { a: 3, <<: *base }',
  'x-oct: 0o17',
  'x-yes: yes',
  'paths:',
  '  /pets:',
  '    get:',
  '      responses:',
  '        200: { description: ok }',
  ''
].join('\n')

// Values that JSON has no text for: `stringToSchema` gives a `Date`,
// `Infinity` and `NaN` for them.
const typedLines = [
  'x-date: 2017-07-21',
  'x-time: 2001-12-14T21:59:43.10-05:00',
  'x-max: .inf',
  'x-min: -.inf',
  'x-none: .nan',
  'x-list: [2024-01-01, .inf, { when: 2024-02-02 }]',
  ''
].join('\n')

/** The schema that generation reads from the text that `generate` gets. */
const readForGeneration = async (document: string): Promise<{ value: unknown; fileType: string }> => {
  const { contents, fileType } = await applyOverlaysStrict({
    document,
    sources: [noChange],
    baseDir: fixtures,
    warn: () => {}
  })

  return { value: stringToSchema(contents), fileType }
}

Deno.test('an overlay that changes nothing leaves a YAML document as a run with no overlays reads it', async () => {
  const { value, fileType } = await readForGeneration(yamlDocument)

  // The expected side has no JSON round trip: it is what generation gets
  // in a run with no overlays.
  assertEquals(value, stringToSchema(yamlDocument))
  assertEquals(fileType, 'json')
})

Deno.test('a date, .inf and .nan of a YAML document keep their types through the overlays', async () => {
  const document = `${yamlDocument}${typedLines}`
  const expected: unknown = stringToSchema(document)
  const { value, fileType } = await readForGeneration(document)

  assertEquals(value, expected)
  // Only YAML has text for these values.
  assertEquals(fileType, 'yaml')

  // The values are of these types, not strings that look like them.
  const typed = v.parse(
    // `v.number()` refuses NaN, so that one is checked below.
    v.object({ 'x-date': v.date(), 'x-max': v.number(), 'x-none': v.unknown() }),
    value
  )

  assertEquals([typed['x-date'].toISOString(), typed['x-max']], ['2017-07-21T00:00:00.000Z', Infinity])
  assertEquals(Object.is(typed['x-none'], NaN), true)
})

Deno.test('applyOverlays gives JSON, and the typed value, for a YAML document with a date', async () => {
  const { json, typed } = await applyOverlays({
    document: 'openapi: 3.1.0\nx-date: 2017-07-21\nx-max: .inf\n',
    sources: [noChange],
    baseDir: fixtures
  })

  // As `JSON.stringify` writes them.
  assertEquals(json, '{"openapi":"3.1.0","x-date":"2017-07-21T00:00:00.000Z","x-max":null}')
  assertEquals(typed, { openapi: '3.1.0', 'x-date': new Date('2017-07-21'), 'x-max': Infinity })

  const plain = await applyOverlays({
    document: 'openapi: 3.1.0\n',
    sources: [noChange],
    baseDir: fixtures
  })

  assertEquals(plain.typed, undefined)
})

Deno.test('applyOverlays stops for an overlay that it cannot read', async () => {
  const error = await assertRejects(() => apply('town', 'there-is-no-such-file'), OverlayError)

  assertStringIncludes(error.message, 'could not read the overlay overlays/there-is-no-such-file.yaml')
})

Deno.test('applyOverlays stops for a document with a syntax error', async () => {
  await assertRejects(
    () => applyOverlays({ document: '{"a": [1, 2', sources: [noChange], baseDir: fixtures }),
    OverlayError,
    'the document cannot be read'
  )
})

Deno.test('applyOverlaysStrict stops for an action that fails', async () => {
  const error = await assertRejects(
    async () =>
      applyOverlaysStrict({
        document: await read('openapi', 'immutable'),
        sources: [updateString],
        baseDir: fixtures,
        warn: () => {}
      }),
    OverlayError
  )

  assertStringIncludes(error.message, 'Cannot apply an update to a value that is not an object or an array. An Overlay 1.1 or later can')
})

Deno.test('applyOverlaysStrict stops for a document that is not an overlay', async () => {
  await assertRejects(
    async () =>
      applyOverlaysStrict({
        document: await read('openapi', 'not-overlay'),
        sources: ['overlays/not-overlay.yaml'],
        baseDir: fixtures,
        warn: () => {}
      }),
    OverlayError,
    'not an Overlay'
  )
})

Deno.test('applyOverlaysStrict warns for a target with no match and goes on', async () => {
  const dir = await Deno.makeTempDir()
  const warnings: string[] = []

  await Deno.writeTextFile(
    join(dir, 'stale.yaml'),
    'overlay: 1.0.0\ninfo:\n  title: T\n  version: 1.0.0\nactions:\n  - target: $.components.schemas.Gone\n    update:\n      a: 1\n'
  )

  const json = await applyOverlaysStrict({
    document: '{"openapi":"3.1.0","paths":{}}',
    sources: ['stale.yaml'],
    baseDir: dir,
    warn: line => warnings.push(line)
  })

  assertEquals(json, { contents: '{"openapi":"3.1.0","paths":{}}', fileType: 'json' })
  assertEquals(warnings, [
    'Warning: overlay stale.yaml: the target $.components.schemas.Gone matched nothing'
  ])

  await Deno.remove(dir, { recursive: true })
})
