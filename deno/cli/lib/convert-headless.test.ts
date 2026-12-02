import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import * as v from 'valibot'
import { convertDocument, ConvertError, OPENAPI_VERSIONS, toOpenApiVersion } from '@/lib/convert-headless.ts'
import type { OpenApiVersion } from '@/lib/convert-headless.ts'

// One small document for each version. Each has something that the other
// versions say in another way, so the steps have work to do.
const sources: Record<OpenApiVersion, unknown> = {
  '2.0': {
    swagger: '2.0',
    info: { title: 'Pets', version: '1' },
    host: 'api.example.com',
    basePath: '/v1',
    schemes: ['https'],
    paths: {
      '/pets': {
        get: {
          produces: ['application/json'],
          responses: { '200': { description: 'ok', schema: { $ref: '#/definitions/Pet' } } }
        }
      }
    },
    definitions: { Pet: { type: 'object', properties: { name: { type: 'string' } } } }
  },
  '3.0': {
    openapi: '3.0.3',
    info: { title: 'Pets', version: '1' },
    paths: {
      '/pets': {
        get: {
          responses: {
            '200': {
              description: 'ok',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } }
            }
          }
        }
      }
    },
    components: {
      schemas: { Pet: { type: 'object', properties: { name: { type: 'string', nullable: true } } } }
    }
  },
  '3.1': {
    openapi: '3.1.0',
    info: { title: 'Pets', version: '1' },
    paths: {},
    webhooks: { born: { post: { responses: { '200': { description: 'ok' } } } } },
    components: {
      schemas: { Pet: { type: 'object', properties: { name: { type: ['string', 'null'] } } } }
    }
  },
  '3.2': {
    openapi: '3.2.0',
    info: { title: 'Pets', version: '1' },
    paths: {
      '/pets': { query: { responses: { '200': { description: 'ok' } } } }
    }
  }
}

const versionFields = v.object({
  swagger: v.optional(v.string()),
  openapi: v.optional(v.string())
})

/** The version that the `swagger` or `openapi` field of a document says. */
const versionOf = (json: string): OpenApiVersion | undefined => {
  const { swagger, openapi } = v.parse(versionFields, JSON.parse(json))

  // A document has one of the two fields, never both.
  if (swagger !== undefined && openapi !== undefined) {
    return undefined
  }

  return toOpenApiVersion(swagger ?? openapi ?? '')
}

for (const from of OPENAPI_VERSIONS) {
  for (const to of OPENAPI_VERSIONS) {
    const name = from === to ? `a ${from} document stays as it is` : `${from} to ${to}`

    Deno.test(`convertDocument gives a document of the version asked for: ${name}`, async () => {
      const document = JSON.stringify(sources[from])

      const converted = await convertDocument({ document, to })

      assertEquals([converted.from, converted.to], [from, to])
      assertEquals(versionOf(converted.json), to)
      // A JSON document has no value that JSON has no text for.
      assertEquals(converted.typed, undefined)

      if (from === to) {
        assertEquals(converted.json, document)
        assertEquals(converted.notes, [])
      }
    })
  }
}

Deno.test('convertDocument writes the JSON with lines for an indent', async () => {
  const { json } = await convertDocument({
    document: '{"openapi":"3.0.3","info":{"title":"T","version":"1"},"paths":{}}',
    to: '3.0',
    indent: 2
  })

  assertStringIncludes(json, '{\n  "openapi": "3.0.3",\n')
})

Deno.test('convertDocument reads a YAML document', async () => {
  // With no quotes, YAML reads the version as the number 2.
  const document = 'swagger: 2.0\ninfo:\n  title: Pets\n  version: "1"\npaths: {}\n'

  const converted = await convertDocument({ document, to: '3.1' })

  assertEquals([converted.from, converted.to], ['2.0', '3.1'])
  assertEquals(versionOf(converted.json), '3.1')
  assertEquals(JSON.parse(converted.json).info, { title: 'Pets', version: '1' })
})

Deno.test('convertDocument keeps a date, .inf and .nan of a YAML document', async () => {
  const document = 'openapi: 3.0.3\ninfo:\n  title: Pets\n  version: "1"\npaths: {}\nx-date: 2017-07-21\nx-max: .inf\n'

  const { json, typed } = await convertDocument({ document, to: '3.1' })

  const extensions = v.object({ 'x-date': v.unknown(), 'x-max': v.unknown() })

  // A date again, and not its text.
  assertEquals(v.parse(extensions, typed), { 'x-date': new Date('2017-07-21'), 'x-max': Infinity })
  // In JSON: what `JSON.stringify` gives.
  assertEquals(v.parse(extensions, JSON.parse(json)), { 'x-date': '2017-07-21T00:00:00.000Z', 'x-max': null })
  assertEquals(versionOf(json), '3.1')
})

Deno.test('convertDocument throws a ConvertError for a document with no version', async () => {
  const error = await assertRejects(
    () => convertDocument({ document: '{"info":{"title":"T","version":"1"}}', to: '3.1' }),
    ConvertError
  )

  assertStringIncludes(error.message, 'could not convert the document: ')

  // `openapi: 2.0` is not a version, and `swagger: 3.0` is not one either.
  await assertRejects(() => convertDocument({ document: '{"openapi":"2.0"}', to: '3.1' }), ConvertError)
  await assertRejects(() => convertDocument({ document: 'swagger: "3.0"\n', to: '3.1' }), ConvertError)
})

Deno.test('convertDocument throws a ConvertError for a document that cannot be read', async () => {
  await assertRejects(() => convertDocument({ document: '{"openapi":', to: '3.1' }), ConvertError)
  await assertRejects(() => convertDocument({ document: 'openapi: [3.1\n', to: '3.1' }), ConvertError)
})

Deno.test('convertDocument converts again after a document that failed', async () => {
  // The module holds one document. A failure must not leave it there.
  await assertRejects(() => convertDocument({ document: '{"info":{}}', to: '3.1' }), ConvertError)

  const { json } = await convertDocument({ document: JSON.stringify(sources['3.1']), to: '3.2' })

  assertEquals(versionOf(json), '3.2')
})

Deno.test('convertDocument gives the notes of the conversion', async () => {
  const note = v.object({
    level: v.picklist(['info', 'warning']),
    pointer: v.string(),
    message: v.string()
  })

  // Down from 3.2 to 2.0: the conversion with the most to say.
  const { notes } = await convertDocument({ document: JSON.stringify(sources['3.2']), to: '2.0' })

  // Each note has the three fields and no other.
  assertEquals(v.parse(v.array(v.strictObject(note.entries)), notes), notes)
})

Deno.test('toOpenApiVersion reads what a user writes for a version', () => {
  assertEquals(
    ['2.0', '3.0', '3.1', '3.2', '2', '3', '3.0.3', '3.1.0', ' 3.2 '].map(toOpenApiVersion),
    ['2.0', '3.0', '3.1', '3.2', '2.0', '3.0', '3.0', '3.1', '3.2']
  )
  assertEquals(
    ['', '4', '3.3', '2.1', 'v3', '3.x', '3.0.3.1', 'swagger2'].map(toOpenApiVersion),
    [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined]
  )
})
