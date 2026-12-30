import { nothing } from '@/dsl/Nothing.ts'
import { assertEquals, assertStrictEquals, assertThrows } from '@std/assert'
import { extractInlineSchemas } from '@/extract/extractInlineSchemas.ts'
import { MAX_INLINE_SCHEMA_KEY_BYTES, toInlineSchemaKey, toInlineSchemaKeyCache } from '@/extract/toInlineSchemaKey.ts'
import { toJsonPath } from '@/extract/toJsonPath.ts'
import { toEndpointName, toEndpointNameOf } from '@/helpers/naming.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { fillers } from '@/testing/mod.ts'

// These tests are the specification of the step: which schemas move, and
// the key each one gets. No error in a run says that a key is wrong.

const object = (properties: Record<string, unknown>) => ({ type: 'object', properties })

/** A schema as the step writes it into the components: with the marker, which has the origin of the schema. */
const moved = (schema: Record<string, unknown>, origin: 'structure' | 'root' = 'structure') => ({
  ...schema,
  'x-skmtc-extracted': origin
})

const json = (schema: unknown) => ({ content: { 'application/json': { schema } } })

type Operations = Record<string, Record<string, unknown>>

const toDocument = (paths: Operations, schemas?: Record<string, unknown>) =>
  toDocumentObject(
    { openapi: '3.1.0', info: { title: 'T', version: '1' }, paths, ...(schemas ? { components: { schemas } } : {}) },
    'the document'
  )

const toKeys = (document: OpenAPIV3.Document): string[] =>
  extractInlineSchemas({ document }).extracted.map(({ key }) => key)

Deno.test('the body and the response of an operation become components named after the operation', () => {
  const document = toDocument({
    '/users/{id}': {
      put: {
        requestBody: json(object({ name: { type: 'string' } })),
        responses: { '200': json(object({ id: { type: 'string' } })) }
      }
    }
  })

  const result = extractInlineSchemas({ document })

  assertEquals(result.extracted, [
    {
      key: 'UpdateApiUsersIdBody',
      pointer: '#/paths/~1users~1{id}/put/requestBody/content/application~1json/schema'
    },
    {
      key: 'UpdateApiUsersIdResponse',
      pointer: '#/paths/~1users~1{id}/put/responses/200/content/application~1json/schema'
    }
  ])
  assertEquals<unknown>(result.document.components, {
    schemas: {
      UpdateApiUsersIdBody: moved(object({ name: { type: 'string' } })),
      UpdateApiUsersIdResponse: moved(object({ id: { type: 'string' } }))
    }
  })
  assertEquals<unknown>(result.document.paths, {
    '/users/{id}': {
      put: {
        requestBody: json({ $ref: '#/components/schemas/UpdateApiUsersIdBody' }),
        responses: { '200': json({ $ref: '#/components/schemas/UpdateApiUsersIdResponse' }) }
      }
    }
  })
})

// The trap: a second copy of the naming rule. The key starts with the name
// that a generator gives the operation, so both come from one function.
Deno.test('the key of a body starts with the endpoint name that generators use', () => {
  const operation = new OasOperation({
    ...fillers.OasOperation,
    method: 'post',
    path: '/users/{id}/profile',
    pathItem: nothing,
    responses: {}
  })

  assertEquals(toEndpointName(operation), toEndpointNameOf({ method: 'post', path: '/users/{id}/profile' }))
  assertEquals(toEndpointNameOf({ method: 'post', path: '/users', infix: '' }), 'CreateUsers')
  assertEquals(toEndpointNameOf({ method: 'post', path: '/users', infix: 'V2' }), 'CreateV2Users')
})

Deno.test('the infix is in the key of a schema of an operation', () => {
  const document = toDocument({
    '/users': { post: { requestBody: json(object({ name: { type: 'string' } })), responses: {} } }
  })
  const segments = ['paths', '/users', 'post', 'requestBody', 'content', 'application/json', 'schema']

  assertEquals(toKeys(document), ['CreateApiUsersBody'])
  assertEquals(toInlineSchemaKey({ segments, document }), 'CreateApiUsersBody')
  assertEquals(toInlineSchemaKey({ segments, document, infix: '' }), 'CreateUsersBody')
})

Deno.test('one cache for the keys of a document gives the keys that no cache gives', () => {
  const body = json(object({ address: object({ '@type': { type: 'string' } }) }))
  const document = toDocument({
    '/users': {
      post: { requestBody: body, responses: { '201': json(object({ id: { type: 'string' } })), '404': json(object({})) } },
      get: { responses: { '200': json(object({})), '201': json(object({})) } }
    }
  })
  const inBody = ['paths', '/users', 'post', 'requestBody', 'content', 'application/json', 'schema']
  const toResponse = (method: string, code: string) => ['paths', '/users', method, 'responses', code, 'content', 'application/json', 'schema']
  const places = [
    inBody,
    [...inBody, 'properties', 'address'],
    [...inBody, 'properties', 'address', 'properties', '@type'],
    toResponse('post', '201'),
    toResponse('post', '404'),
    // The primary response of `get` is `200`: the answer for `post` is not read for it.
    toResponse('get', '200'),
    toResponse('get', '201'),
    [...toResponse('post', '201'), 'properties', 'id']
  ]
  const cache = toInlineSchemaKeyCache()
  const keys = places.map(segments => toInlineSchemaKey({ segments, document, cache }))

  assertEquals(keys, places.map(segments => toInlineSchemaKey({ segments, document })))
  assertEquals(keys, [
    'CreateApiUsersBody',
    'CreateApiUsersBody_properties_address',
    'CreateApiUsersBody_properties_address_properties_typekocalj',
    'CreateApiUsersResponse',
    'CreateApiUsers404Response',
    'GetApiUsersResponse',
    'GetApiUsers201Response',
    'CreateApiUsersResponse_properties_id'
  ])
  // One cache holds the name for each infix.
  assertEquals(toInlineSchemaKey({ segments: inBody, document, infix: '', cache }), 'CreateUsersBody')
  assertEquals(toInlineSchemaKey({ segments: inBody, document, cache }), 'CreateApiUsersBody')
})

Deno.test('a schema below another has the key of that one and its steps, and moves first', () => {
  const document = toDocument(
    {
      '/users': {
        get: {
          responses: {
            '200': json({ type: 'array', items: object({ address: object({ city: { type: 'string' } }) }) })
          }
        }
      }
    },
    {
      User: object({ pet: { oneOf: [object({ bark: { type: 'boolean' } }), { $ref: '#/components/schemas/Cat' }] } }),
      Cat: { type: 'string' }
    }
  )

  const result = extractInlineSchemas({ document })

  assertEquals(
    result.extracted.map(({ key }) => key),
    [
      'GetApiUsersResponse_items_properties_address',
      'GetApiUsersResponse_items',
      'GetApiUsersResponse',
      'User_properties_pet_oneOf_0',
      'User_properties_pet'
    ]
  )
  // The array of the response is a component, and so are its items.
  assertEquals<unknown>(result.document.paths, {
    '/users': {
      get: {
        responses: {
          '200': json({ $ref: '#/components/schemas/GetApiUsersResponse' })
        }
      }
    }
  })
  assertEquals<unknown>(result.document.components, {
    schemas: {
      User: object({ pet: { $ref: '#/components/schemas/User_properties_pet' } }),
      Cat: { type: 'string' },
      GetApiUsersResponse_items_properties_address: moved(object({ city: { type: 'string' } })),
      GetApiUsersResponse_items: moved(
        object({ address: { $ref: '#/components/schemas/GetApiUsersResponse_items_properties_address' } })
      ),
      // An array is a component only as the root schema of the response.
      GetApiUsersResponse: moved(
        { type: 'array', items: { $ref: '#/components/schemas/GetApiUsersResponse_items' } },
        'root'
      ),
      User_properties_pet_oneOf_0: moved(object({ bark: { type: 'boolean' } })),
      User_properties_pet: moved({
        oneOf: [{ $ref: '#/components/schemas/User_properties_pet_oneOf_0' }, { $ref: '#/components/schemas/Cat' }]
      })
    }
  })
})

// Each of these is not an object, a choice or a list of names.
Deno.test('a scalar, an array, a constant and a wrapper stay where they are', () => {
  const stays = {
    scalar: { type: 'string', format: 'date' },
    list: { type: 'array', items: { type: 'integer' } },
    untyped: {},
    constant: { type: 'string', enum: ['dog'] },
    flag: { type: 'boolean', enum: [true, false] },
    orNull: { anyOf: [{ $ref: '#/components/schemas/Other' }, { type: 'null' }] },
    wrapper: { allOf: [{ $ref: '#/components/schemas/Other' }], description: 'The other one.' },
    reference: { $ref: '#/components/schemas/Other' }
  }
  const document = toDocument({}, { Thing: object(stays), Other: { type: 'string' } })

  const result = extractInlineSchemas({ document })

  assertEquals(result.extracted, [])
  assertEquals(result.document, document)
  assertStrictEquals(result.overlay, undefined)
})

// The trap: to leave a map inline because a language can write it with no
// name. The parser reads it as an object, and the types say that no object
// is inline.
Deno.test('each object moves: a map and an object with no properties too', () => {
  const document = toDocument(
    {},
    {
      Thing: object({
        map: { type: 'object', additionalProperties: { type: 'string' } },
        empty: { type: 'object' },
        orNull: { type: ['object', 'null'], properties: { a: { type: 'string' } } },
        untyped: { properties: { a: { type: 'string' } } }
      })
    }
  )

  assertEquals(toKeys(document), [
    'Thing_properties_map',
    'Thing_properties_empty',
    'Thing_properties_orNull',
    'Thing_properties_untyped'
  ])
})

Deno.test('an enum, a union and an intersection move', () => {
  const document = toDocument(
    {},
    {
      Thing: object({
        role: { type: 'string', enum: ['admin', 'member'] },
        size: { oneOf: [{ type: 'string' }, { type: 'number' }] },
        both: { allOf: [{ $ref: '#/components/schemas/A' }, { $ref: '#/components/schemas/B' }] }
      }),
      A: object({ a: { type: 'string' } }),
      B: object({ b: { type: 'string' } })
    }
  )

  assertEquals(toKeys(document), ['Thing_properties_role', 'Thing_properties_size', 'Thing_properties_both'])
})

// The parser merges the members of `allOf` into the schema that has them. A
// schema of the merged schema has no position in the document, so the step
// leaves it. The parser makes it a component in each run.
Deno.test('a member of allOf stays, and so does an object in it', () => {
  const document = toDocument(
    {},
    {
      Thing: {
        allOf: [{ $ref: '#/components/schemas/Base' }, object({ owner: object({ name: { type: 'string' } }) })]
      }
    }
  )

  assertEquals(toKeys(document), [])
})

Deno.test('a response that is not the primary one has its code, and a second media type its name', () => {
  const error = object({ message: { type: 'string' } })
  const document = toDocument({
    '/files': {
      post: {
        requestBody: {
          content: {
            'multipart/form-data': { schema: object({ file: { type: 'string', format: 'binary' } }) },
            'application/json': { schema: object({ url: { type: 'string' } }) }
          }
        },
        responses: { '201': json(error), '200': json(error), '404': json(error), default: json(error) }
      }
    }
  })

  assertEquals(toKeys(document), [
    'CreateApiFilesBodyMultipartFormData',
    'CreateApiFilesBody',
    // An object lists keys that are whole numbers in their order as numbers.
    'CreateApiFilesResponse',
    'CreateApiFiles201Response',
    'CreateApiFiles404Response',
    'CreateApiFilesDefaultResponse'
  ])
})

Deno.test('a body with no JSON media type gives its first media type the plain key', () => {
  const document = toDocument({
    '/forms': {
      post: {
        requestBody: {
          content: { 'application/x-www-form-urlencoded': { schema: object({ a: { type: 'string' } }) } }
        },
        responses: {}
      }
    }
  })

  assertEquals(toKeys(document), ['CreateApiFormsBody'])
})

// The trap: to write over a component that the author of the document made.
Deno.test('a key that a component has gets a counter, and the component stays as it is', () => {
  const taken = { type: 'string', description: 'Written by the author.' }
  const document = toDocument(
    { '/users': { post: { requestBody: json(object({ name: { type: 'string' } })), responses: {} } } },
    { CreateApiUsersBody: taken, CreateApiUsersBody2: taken }
  )

  const result = extractInlineSchemas({ document })

  assertEquals(
    result.extracted.map(({ key }) => key),
    ['CreateApiUsersBody3']
  )
  assertEquals<unknown>(result.document.components, {
    schemas: {
      CreateApiUsersBody: taken,
      CreateApiUsersBody2: taken,
      CreateApiUsersBody3: moved(object({ name: { type: 'string' } }))
    }
  })
})

Deno.test('a body or a response that is a $ref stays, and the document given does not change', () => {
  const document = toDocumentObject(
    {
      ...toDocument({
        '/users': {
          post: {
            requestBody: { $ref: '#/components/requestBodies/User' },
            responses: { '200': { $ref: '#/components/responses/User' }, '404': json(object({ m: { type: 'string' } })) }
          }
        }
      }),
      components: { requestBodies: { User: json({ type: 'string' }) }, responses: { User: json({ type: 'string' }) } }
    },
    'the document'
  )
  const before = structuredClone(document)

  // The body and the response of `components` are schemas of a body and of a response too.
  assertEquals(toKeys(document), ['CreateApiUsers404Response', 'UserResponse', 'UserBody'])
  assertEquals(document, before)
})

Deno.test('a document that the step has read gives itself back', () => {
  const document = toDocument(
    { '/users': { get: { responses: { '200': json({ type: 'array', items: object({ id: { type: 'string' } }) }) } } } },
    { User: object({ role: { type: 'string', enum: ['a', 'b'] } }) }
  )

  const once = extractInlineSchemas({ document })
  const twice = extractInlineSchemas({ document: once.document })

  assertEquals(once.extracted.length, 3)
  assertEquals(twice.extracted, [])
  assertEquals(twice.document, once.document)
})

Deno.test('the Overlay has five actions for each schema: a place, a copy, the marker, a removal and the $ref', () => {
  const document = toDocument({}, { Thing: object({ "owner's": object({ name: { type: 'string' } }) }) })

  const { overlay, extracted } = extractInlineSchemas({ document })
  const [{ key }] = extracted
  const source = "$['components']['schemas']['Thing']['properties']['owner\\'s']"

  assertEquals(overlay, {
    overlay: '1.1.0',
    info: { title: 'Inline schemas as components', version: '1.0.0' },
    actions: [
      { target: '$', update: { components: { schemas: { [key]: {} } } } },
      { target: `$['components']['schemas']['${key}']`, copy: source },
      { target: `$['components']['schemas']['${key}']`, update: { 'x-skmtc-extracted': 'structure' } },
      { target: `${source}.*`, remove: true },
      { target: source, update: { $ref: `#/components/schemas/${key}` } }
    ]
  })
})

const USERS_RESPONSE = '#/paths/~1users/get/responses/200/content/application~1json/schema'

Deno.test('a $ref into a moved schema gets the place that its target moves to, and its target stays in that schema', () => {
  const document = toDocument({
    '/users': { get: { responses: { '200': json(object({ addr: object({ city: object({ name: { type: 'string' } }) }) })) } } },
    '/addr': { get: { responses: { '200': json({ $ref: `${USERS_RESPONSE}/properties/addr` }) } } },
    '/name': { get: { responses: { '200': json({ $ref: `${USERS_RESPONSE}/properties/addr/properties/city/properties/name` }) } } }
  })

  const { document: result, overlay } = extractInlineSchemas({ document })
  const toSchema = (path: string) => result.paths[path]?.get?.responses['200']

  // `addr` is the target of a `$ref`, so it is no component of its own: it moves with the response.
  assertEquals<unknown>(toSchema('/addr'), json({ $ref: '#/components/schemas/GetApiUsersResponse/properties/addr' }))
  assertEquals<unknown>(
    result.components?.schemas?.GetApiUsersResponse,
    moved({
      type: 'object',
      properties: {
        addr: object({ city: { $ref: '#/components/schemas/GetApiUsersResponse_properties_addr_properties_city' } })
      }
    })
  )
  assertEquals<unknown>(
    toSchema('/name'),
    json({ $ref: '#/components/schemas/GetApiUsersResponse_properties_addr_properties_city/properties/name' })
  )
  // The Overlay changes each of them first, where the document has it.
  assertEquals(overlay?.actions.slice(0, 2), [
    {
      target: "$['paths']['/addr']['get']['responses']['200']['content']['application/json']['schema']",
      update: { $ref: '#/components/schemas/GetApiUsersResponse/properties/addr' }
    },
    {
      target: "$['paths']['/name']['get']['responses']['200']['content']['application/json']['schema']",
      update: { $ref: '#/components/schemas/GetApiUsersResponse_properties_addr_properties_city/properties/name' }
    }
  ])
})

Deno.test('one object at two places moves from each place, as it does in a file', () => {
  const shared = object({ addr: object({ city: { type: 'string' } }) })
  const document = toDocument({
    '/a': { get: { responses: { '200': json(shared) } } },
    '/b': { get: { responses: { '200': json(shared) } } }
  })

  const result = extractInlineSchemas({ document })

  assertEquals(
    result.extracted.map(({ key }) => key),
    ['GetApiAResponse_properties_addr', 'GetApiAResponse', 'GetApiBResponse_properties_addr', 'GetApiBResponse']
  )
  assertEquals<unknown>(
    result.document.components?.schemas?.GetApiBResponse,
    moved(object({ addr: { $ref: '#/components/schemas/GetApiBResponse_properties_addr' } }))
  )
})

Deno.test('a document that has an object inside itself stops the step', () => {
  const inside: Record<string, unknown> = { name: { type: 'string' } }
  const cycle = object(inside)

  inside.self = cycle

  const document = toDocument({ '/a': { get: { responses: { '200': json({ type: 'string' }) } } } })

  Reflect.set(document, 'x-cycle', cycle)

  assertThrows(() => extractInlineSchemas({ document }), Error, 'it has an object inside itself')
})

Deno.test('a schema below a body has the key that the body gets, when a component has the key of the body', () => {
  const document = toDocument(
    {
      '/users': {
        post: {
          requestBody: json(object({ addr: object({ city: { type: 'string' } }) })),
          responses: { '204': { description: 'done' } }
        }
      }
    },
    { CreateApiUsersBody: object({ addr: object({ zip: { type: 'string' } }) }) }
  )

  assertEquals(toKeys(document), [
    'CreateApiUsersBody2_properties_addr',
    'CreateApiUsersBody2',
    'CreateApiUsersBody_properties_addr'
  ])
})

Deno.test('a schema below a response has the key that the response gets, when another response has the key first', () => {
  // Both responses want `GetApiUsersIdResponse`. The array of the first has it, and its items have it too.
  const document = toDocument({
    '/users/{id}': { get: { responses: { '200': json({ type: 'array', items: object({ a: { type: 'string' } }) }) } } },
    '/users/id': { get: { responses: { '200': json(object({ b: object({ c: { type: 'string' } }) })) } } }
  })

  assertEquals(toKeys(document), [
    'GetApiUsersIdResponse_items',
    'GetApiUsersIdResponse',
    'GetApiUsersIdResponse2_properties_b',
    'GetApiUsersIdResponse2'
  ])
})

Deno.test('a key is 120 bytes at most: a longer one keeps its start and its last steps, with a hash of the whole key', () => {
  const name = 'aPropertyWithAVeryLongNameIndeedForATest'
  const toDeep = (depth: number): unknown => (depth === 0 ? { type: 'string' } : object({ [name]: toDeep(depth - 1) }))
  const keys = toKeys(toDocument({}, { Holder: toDeep(6) }))
  const sizes = keys.map(key => new TextEncoder().encode(key).length)

  assertEquals(keys.length, 5)
  assertEquals(new Set(keys).size, 5)
  assertEquals(Math.max(...sizes) <= MAX_INLINE_SCHEMA_KEY_BYTES, true)
  // Two steps fit in a key as it is. Each longer key has the last two steps.
  assertEquals(keys.at(-1), `Holder_properties_${name}`)
  assertEquals(keys.at(-2), `Holder_properties_${name}_properties_${name}`)
  assertEquals(
    keys.slice(0, 3).map(key => key.replace(/^Holder_[0-9a-z]+_/, 'Holder_#_')),
    Array.from({ length: 3 }, () => `Holder_#_properties_${name}_properties_${name}`)
  )
})

Deno.test('the 120 bytes of a key are bytes of UTF-8: a name in another script has fewer characters', () => {
  const name = '住所の詳細な説明'
  const toDeep = (depth: number): unknown => (depth === 0 ? { type: 'string' } : object({ [name]: toDeep(depth - 1) }))
  const keys = toKeys(toDocument({}, { ['顧客'.repeat(15)]: toDeep(5) }))
  const sizes = keys.map(key => new TextEncoder().encode(key).length)

  assertEquals(new Set(keys).size, 4)
  assertEquals(Math.max(...sizes) <= MAX_INLINE_SCHEMA_KEY_BYTES, true)
  assertEquals(Math.max(...keys.map(key => key.length)) < 80, true)
})

Deno.test('an enum that is the schema of `*/*` stays, so the body is no JSON after the step either', () => {
  const choice = { type: 'string', enum: ['UP', 'DOWN'] }
  const document = toDocument({
    '/health': { get: { responses: { '200': { description: 'ok', content: { '*/*': { schema: choice } } } } } },
    '/state': { get: { responses: { '200': json(choice) } } }
  })

  const result = extractInlineSchemas({ document })

  assertEquals(result.extracted.map(({ key }) => key), ['GetApiStateResponse'])
  assertEquals<unknown>(result.document.paths['/health']?.get?.responses['200'], {
    description: 'ok',
    content: { '*/*': { schema: choice } }
  })
})

Deno.test('a boolean and a schema with no type that are the schema of `*/*` stay: a `$ref` there would say JSON', () => {
  const toResponses = (schema: Record<string, unknown>) => ({
    responses: { '200': { description: 'ok', content: { '*/*': { schema } } } }
  })
  const document = toDocument({
    '/flag': { get: toResponses({ type: 'boolean' }) },
    '/untyped': { get: toResponses({}) }
  })

  assertEquals(extractInlineSchemas({ document }).extracted, [])
})

Deno.test('`*/*` beside `application/json` has `Any` in its key, in each order', () => {
  const any = { schema: object({ a: { type: 'string' } }) }
  const jsonMedia = { schema: object({ b: { type: 'string' } }) }
  const toBodyKeys = (content: Record<string, unknown>) =>
    toKeys(toDocument({ '/users': { post: { requestBody: { content }, responses: { '204': { description: 'done' } } } } }))

  assertEquals(toBodyKeys({ '*/*': any, 'application/json': jsonMedia }), ['CreateApiUsersBodyAny', 'CreateApiUsersBody'])
  assertEquals(toBodyKeys({ 'application/json': jsonMedia, '*/*': any }), ['CreateApiUsersBody', 'CreateApiUsersBodyAny'])
})

Deno.test('the itemSchema of a 3.2 media type has `Item` in its key', () => {
  const document = toDocumentObject(
    {
      openapi: '3.2.0',
      info: { title: 'T', version: '1' },
      paths: {
        '/events': {
          get: {
            responses: {
              '200': { description: 'ok', content: { 'application/jsonl': { itemSchema: object({ id: { type: 'string' } }) } } }
            }
          }
        }
      }
    },
    'the document'
  )

  assertEquals(toKeys(document), ['GetApiEventsResponseItem'])
})

Deno.test('toJsonPath writes a key with a quote, a backslash or a control character so that it selects one place', () => {
  assertEquals(toJsonPath(['paths', '/a b', 0]), "$['paths']['/a b'][0]")
  assertEquals(toJsonPath(["it's", 'a\\b', 'line\nbreak', '\u0001']), "$['it\\'s']['a\\\\b']['line\\nbreak']['\\u0001']")
})
