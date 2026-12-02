import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import { parse as parseYaml } from '@std/yaml/parse'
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
    errors: ['overlay.json: $.info.title: Cannot apply an update to a non-object value'],
    warnings: ['overlay.json: the target $.components.schemas.Gone matched nothing']
  })

  await Deno.remove(dir, { recursive: true })
})

Deno.test('applyOverlays writes JSON with lines for an indent', async () => {
  const { json } = await applyOverlays({
    document: 'openapi: 3.1.0\ninfo:\n  title: T\n',
    sources: ['overlays/empty.yaml'],
    baseDir: fixtures,
    indent: 2
  })

  assertEquals(json, '{\n  "openapi": "3.1.0",\n  "info": {\n    "title": "T"\n  }\n}')
})

Deno.test('applyOverlays reads a YAML document whose response codes have no quotes', async () => {
  const { json } = await applyOverlays({
    document: 'openapi: 3.1.0\npaths:\n  /pets:\n    get:\n      responses:\n        200:\n          description: ok\n',
    sources: ['overlays/empty.yaml'],
    baseDir: fixtures
  })

  assertEquals(JSON.parse(json).paths['/pets'].get.responses, { '200': { description: 'ok' } })
})

Deno.test('applyOverlays stops for a YAML document with a key twice, and names the line', async () => {
  await assertRejects(
    () => applyOverlays({ document: 'a: 1\nb: 2\na: 3\n', sources: ['overlays/empty.yaml'], baseDir: fixtures }),
    OverlayError,
    'Duplicate key: a (line 3)'
  )
})

Deno.test('applyOverlays stops for an overlay that it cannot read', async () => {
  const error = await assertRejects(() => apply('town', 'there-is-no-such-file'), OverlayError)

  assertStringIncludes(error.message, 'could not read the overlay overlays/there-is-no-such-file.yaml')
})

Deno.test('applyOverlays stops for a document with a syntax error', async () => {
  await assertRejects(
    () => applyOverlays({ document: '{"a": [1, 2', sources: ['overlays/empty.yaml'], baseDir: fixtures }),
    OverlayError,
    'the document cannot be read'
  )
})

Deno.test('applyOverlaysStrict stops for an action that fails', async () => {
  const error = await assertRejects(
    async () =>
      applyOverlaysStrict({
        document: await read('openapi', 'immutable'),
        sources: ['overlays/immutable.yaml'],
        baseDir: fixtures,
        warn: () => {}
      }),
    OverlayError
  )

  assertStringIncludes(error.message, 'Cannot apply an update to a non-object value')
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
    'overlay: 1.0.0\nactions:\n  - target: $.components.schemas.Gone\n    update:\n      a: 1\n'
  )

  const json = await applyOverlaysStrict({
    document: '{"openapi":"3.1.0","paths":{}}',
    sources: ['stale.yaml'],
    baseDir: dir,
    warn: line => warnings.push(line)
  })

  assertEquals(json, '{"openapi":"3.1.0","paths":{}}')
  assertEquals(warnings, [
    'Warning: overlay stale.yaml: the target $.components.schemas.Gone matched nothing'
  ])

  await Deno.remove(dir, { recursive: true })
})
