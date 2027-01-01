import { assertEquals } from '@std/assert'
import { isTextMediaType } from '@/oas/mediaType/textMediaType.ts'
import { SchemaPositions } from '@/parse/SchemaPositions.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const toObject = (properties: Record<string, unknown>) => ({ type: 'object', properties })
const toContent = (mediaType: string, schema: unknown) => ({ content: { [mediaType]: { schema } } })

const JSON_BODY = '#/paths/~1pets/post/requestBody/content/application~1json/schema'
const MULTIPART_BODY = '#/paths/~1photos/post/requestBody/content/multipart~1form-data/schema'
const JSON_RESPONSE = '#/components/responses/Pet/content/application~1json/schema'

const document = {
  openapi: '3.1.0',
  paths: {
    '/pets': {
      parameters: [{ $ref: '#/components/parameters/Sort' }],
      post: {
        requestBody: toContent('application/json', ref('NewPet')),
        responses: { '200': { $ref: '#/components/responses/Pet' } }
      },
      get: {
        responses: { '200': { $ref: '#/components/responses/Pet' } }
      }
    },
    '/photos': {
      post: {
        requestBody: toContent('multipart/form-data', toObject({ photo: ref('Photo'), owner: ref('Owner') })),
        responses: { '204': { description: 'ok', headers: { 'X-Photo': { schema: ref('PhotoId') } } } }
      }
    }
  },
  webhooks: {
    petAdded: { post: { requestBody: toContent('application/json', ref('Event')) } }
  },
  components: {
    parameters: { Sort: { name: 'sort', in: 'query', schema: ref('Sort') } },
    responses: { Pet: { description: 'ok', ...toContent('application/json', ref('Pet')) } },
    schemas: {
      NewPet: toObject({ owner: ref('Owner') }),
      Pet: toObject({ owner: ref('Owner'), friends: { type: 'array', items: ref('Pet') } }),
      Owner: toObject({ pets: { type: 'array', items: ref('Pet') }, example: { example: ref('Ignored') } }),
      Photo: { type: 'string', format: 'binary' },
      PhotoId: { type: 'string' },
      Sort: { type: 'string' },
      Event: toObject({}),
      Ignored: toObject({}),
      Unused: toObject({ pet: ref('Pet') })
    }
  }
}

const positions = new SchemaPositions(document)
const at = (name: string) => positions.at(`#/components/schemas/${name}`)

Deno.test('SchemaPositions: a schema has the kinds of each position that reaches it', () => {
  assertEquals(at('NewPet'), { request: true, response: false, bytes: false, text: JSON_BODY })
  assertEquals(at('Photo'), { request: true, response: false, bytes: true, text: undefined })
  assertEquals(at('PhotoId'), {
    request: false,
    response: true,
    bytes: false,
    text: '#/paths/~1photos/post/responses/204/headers/X-Photo/schema'
  })
  assertEquals(at('Sort'), { request: true, response: false, bytes: false, text: '#/components/parameters/Sort/schema' })
})

Deno.test('SchemaPositions: the kinds go through a cycle of $refs, and the first text position is kept', () => {
  // `Pet` and `Owner` refer to each other. A JSON body, a JSON response and a multipart body reach both.
  assertEquals(at('Owner'), { request: true, response: true, bytes: true, text: JSON_BODY })
  assertEquals(at('Pet'), { request: true, response: true, bytes: true, text: JSON_BODY })
})

Deno.test('SchemaPositions: the schema of a position has its own kinds', () => {
  assertEquals(positions.at(JSON_BODY), { request: true, response: false, bytes: false, text: JSON_BODY })
  assertEquals(positions.at(MULTIPART_BODY), { request: true, response: false, bytes: true, text: undefined })
  assertEquals(positions.at(JSON_RESPONSE), { request: false, response: true, bytes: false, text: JSON_RESPONSE })
})

Deno.test('SchemaPositions: a schema that no operation reaches has no position', () => {
  assertEquals(at('Unused'), undefined)
  // Only a webhook uses it.
  assertEquals(at('Event'), undefined)
  // The `$ref` is in an `example`, which is data.
  assertEquals(at('Ignored'), undefined)
  assertEquals(positions.at('#/webhooks/petAdded/post/requestBody/content/application~1json/schema'), undefined)
})

Deno.test('SchemaPositions: around() adds the kinds of each schema that the pointer is inside', () => {
  assertEquals(positions.around('#/components/schemas/NewPet/properties/owner'), at('NewPet'))
  assertEquals(positions.around(`${MULTIPART_BODY}/properties/photo`), positions.at(MULTIPART_BODY))
  assertEquals(positions.around('#/components/schemas/Unused/properties/pet'), undefined)
})

Deno.test('SchemaPositions: a document with no paths, or that is no object, has no positions', () => {
  assertEquals(new SchemaPositions({ openapi: '3.1.0' }).at('#/components/schemas/Pet'), undefined)
  assertEquals(new SchemaPositions('text').around('#/components/schemas/Pet'), undefined)
})

Deno.test('isTextMediaType: JSON, URL-encoded, XML and text/* can only hold text', () => {
  const textTypes = [
    'application/json',
    'Application/JSON; charset=utf-8',
    'application/vnd.api+json',
    'application/*+json',
    'application/x-ndjson',
    'application/jsonl',
    'text/json',
    'application/x-www-form-urlencoded',
    'application/xml',
    'text/xml',
    'application/atom+xml',
    'text/plain',
    'text/csv',
    'text/event-stream'
  ]
  const byteTypes = [
    'multipart/form-data',
    'multipart/mixed',
    'application/octet-stream',
    'image/png',
    'audio/mpeg',
    'video/mp4',
    'application/pdf',
    'application/zip',
    'application/yaml',
    'application/*',
    '*/*'
  ]

  assertEquals(textTypes.filter(mediaType => !isTextMediaType(mediaType)), [])
  assertEquals(byteTypes.filter(isTextMediaType), [])
})
