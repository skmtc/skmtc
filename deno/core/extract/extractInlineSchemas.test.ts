import { assertEquals, assertStrictEquals } from '@std/assert'
import { extractInlineSchemas } from '@/extract/extractInlineSchemas.ts'
import { toJsonPath } from '@/extract/toJsonPath.ts'
import { toEndpointName, toEndpointNameOf } from '@/helpers/naming.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'

// These tests are the specification of the step: which schemas move, and
// the key each one gets. No error in a run says that a key is wrong.

const object = (properties: Record<string, unknown>) => ({ type: 'object', properties })

const json = (schema: unknown) => ({ content: { 'application/json': { schema } } })

type Operations = Record<string, Record<string, unknown>>

const toDocument = (paths: Operations, schemas?: Record<string, unknown>) => ({
  openapi: '3.1.0',
  info: { title: 'T', version: '1' },
  paths,
  ...(schemas ? { components: { schemas } } : {})
})

const toKeys = (document: Record<string, unknown>, infix?: string): string[] =>
  extractInlineSchemas({ document, infix }).extracted.map(({ key }) => key)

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
  assertEquals(result.document.components, {
    schemas: {
      UpdateApiUsersIdBody: object({ name: { type: 'string' } }),
      UpdateApiUsersIdResponse: object({ id: { type: 'string' } })
    }
  })
  assertEquals(result.document.paths, {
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
    method: 'post',
    path: '/users/{id}/profile',
    pathItem: undefined,
    responses: {}
  })

  assertEquals(toEndpointName(operation), toEndpointNameOf({ method: 'post', path: '/users/{id}/profile' }))
  assertEquals(toEndpointNameOf({ method: 'post', path: '/users', infix: '' }), 'CreateUsers')
  assertEquals(toEndpointNameOf({ method: 'post', path: '/users', infix: 'V2' }), 'CreateV2Users')
})

Deno.test('the infix of the run is in each key of an operation', () => {
  const document = toDocument({
    '/users': { post: { requestBody: json(object({ name: { type: 'string' } })), responses: {} } }
  })

  assertEquals(toKeys(document), ['CreateApiUsersBody'])
  assertEquals(toKeys(document, ''), ['CreateUsersBody'])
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
    { User: object({ pet: { oneOf: [object({ bark: { type: 'boolean' } }), { $ref: '#/components/schemas/Cat' }] } }) }
  )

  const result = extractInlineSchemas({ document })

  assertEquals(
    result.extracted.map(({ key }) => key),
    [
      'GetApiUsersResponse_items_properties_address',
      'GetApiUsersResponse_items',
      'User_properties_pet_oneOf_0',
      'User_properties_pet'
    ]
  )
  // The array stays in the response. Its items are the component.
  assertEquals(result.document.paths, {
    '/users': {
      get: {
        responses: {
          '200': json({ type: 'array', items: { $ref: '#/components/schemas/GetApiUsersResponse_items' } })
        }
      }
    }
  })
  assertEquals(result.document.components, {
    schemas: {
      User: object({ pet: { $ref: '#/components/schemas/User_properties_pet' } }),
      GetApiUsersResponse_items_properties_address: object({ city: { type: 'string' } }),
      GetApiUsersResponse_items: object({
        address: { $ref: '#/components/schemas/GetApiUsersResponse_items_properties_address' }
      }),
      User_properties_pet_oneOf_0: object({ bark: { type: 'boolean' } }),
      User_properties_pet: {
        oneOf: [{ $ref: '#/components/schemas/User_properties_pet_oneOf_0' }, { $ref: '#/components/schemas/Cat' }]
      }
    }
  })
})

// Each of these has a form with no name in every language, or is not a
// thing of its own.
Deno.test('a scalar, an array, a map, a constant and a wrapper stay where they are', () => {
  const stays = {
    scalar: { type: 'string', format: 'date' },
    list: { type: 'array', items: { type: 'integer' } },
    map: { type: 'object', additionalProperties: { type: 'string' } },
    empty: { type: 'object' },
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

Deno.test('an enum, a union and an intersection move', () => {
  const document = toDocument(
    {},
    {
      Thing: object({
        role: { type: 'string', enum: ['admin', 'member'] },
        size: { oneOf: [{ type: 'string' }, { type: 'number' }] },
        both: { allOf: [{ $ref: '#/components/schemas/A' }, { $ref: '#/components/schemas/B' }] }
      })
    }
  )

  assertEquals(toKeys(document), ['Thing_properties_role', 'Thing_properties_size', 'Thing_properties_both'])
})

// The trap: the parser merges the members of `allOf` into the schema that
// has them, so a member as a component would be a model that nothing uses.
Deno.test('a member of allOf stays, and an object in it moves', () => {
  const document = toDocument(
    {},
    {
      Thing: {
        allOf: [{ $ref: '#/components/schemas/Base' }, object({ owner: object({ name: { type: 'string' } }) })]
      }
    }
  )

  assertEquals(toKeys(document), ['Thing_allOf_1_properties_owner'])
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
  assertEquals(result.document.components, {
    schemas: {
      CreateApiUsersBody: taken,
      CreateApiUsersBody2: taken,
      CreateApiUsersBody3: object({ name: { type: 'string' } })
    }
  })
})

Deno.test('a body or a response that is a $ref stays, and the document given does not change', () => {
  const document = toDocument({
    '/users': {
      post: {
        requestBody: { $ref: '#/components/requestBodies/User' },
        responses: { '200': { $ref: '#/components/responses/User' }, '404': json(object({ m: { type: 'string' } })) }
      }
    }
  })
  const before = structuredClone(document)

  assertEquals(toKeys(document), ['CreateApiUsers404Response'])
  assertEquals(document, before)
})

Deno.test('a document that the step has read gives itself back', () => {
  const document = toDocument(
    { '/users': { get: { responses: { '200': json({ type: 'array', items: object({ id: { type: 'string' } }) }) } } } },
    { User: object({ role: { type: 'string', enum: ['a', 'b'] } }) }
  )

  const once = extractInlineSchemas({ document })
  const twice = extractInlineSchemas({ document: once.document })

  assertEquals(once.extracted.length, 2)
  assertEquals(twice.extracted, [])
  assertEquals(twice.document, once.document)
})

Deno.test('the Overlay has four actions for each schema: a place, a copy, a removal and the $ref', () => {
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
      { target: `${source}.*`, remove: true },
      { target: source, update: { $ref: `#/components/schemas/${key}` } }
    ]
  })
})

Deno.test('toJsonPath writes a key with a quote, a backslash or a control character so that it selects one place', () => {
  assertEquals(toJsonPath(['paths', '/a b', 0]), "$['paths']['/a b'][0]")
  assertEquals(toJsonPath(["it's", 'a\\b', 'line\nbreak', '\u0001']), "$['it\\'s']['a\\\\b']['line\\nbreak']['\\u0001']")
})
