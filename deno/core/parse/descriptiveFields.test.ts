import { assert, assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'

// Tags and external docs do not change how an operation renders. A malformed
// tag entry is left out with an INVALID_TAG warning, and an operation
// `tags` that is a string is read as one tag with the same warning; an invalid
// `externalDocs` is left out with an INVALID_EXTERNAL_DOCS warning and its
// parent (document, tag, operation, webhook, schema) is kept. A `summary` or
// `description` that is not a string is left out with an INVALID_DESCRIPTION
// warning, and its object is kept.

type Logged = { type: string; level: string; message: string; location: string }

const missingUrl = 'Invalid key: Expected "url" but received undefined'

const invalidExternalDocs = (location: string, reason = missingUrl): Logged => ({
  type: 'INVALID_EXTERNAL_DOCS',
  level: 'warning',
  message: `External docs object is invalid (${reason}); left out`,
  location
})

const invalidTag = (location: string): Logged => ({
  type: 'INVALID_TAG',
  level: 'warning',
  message: 'Tag is not an object with a string name; left out',
  location
})

const invalidDescription = (location: string, key: 'summary' | 'description'): Logged => ({
  type: 'INVALID_DESCRIPTION',
  level: 'warning',
  message: `"${key}" is not a string; left out`,
  location
})

const operationWith = (externalDocs: unknown) => ({
  operationId: 'listPets',
  externalDocs,
  responses: { '200': { description: 'ok' } }
})

// Documents in the wild hold values the parser's input type does not allow.
const toDocument = (openapi: string, fields: Record<string, unknown>): OpenAPIV3.Document =>
  JSON.parse(JSON.stringify({ openapi, info: { title: 't', version: '0' }, paths: {}, ...fields }))

const parse = (document: OpenAPIV3.Document) => {
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  const result = context.parse(new StackTrail(['TEST']))
  assert(result.type === 'oas')

  const logged: Logged[] = context.issues.map(({ type, level, message, location }) => ({
    type,
    level,
    message,
    location
  }))

  return { document: result.value, logged }
}

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} invalid externalDocs are left out and every parent is kept`, () => {
    const { document, logged } = parse(
      toDocument(openapi, {
        externalDocs: { description: 'no url' },
        tags: [{ name: 'pets', externalDocs: { description: 'no url' } }],
        paths: { '/pets': { get: operationWith({}) } },
        webhooks: { newPet: { post: operationWith({ url: 1 }) } },
        components: {
          schemas: {
            Pet: { type: 'object', externalDocs: {} },
            // The union reads its own `externalDocs` (the x-expansionResources
            // path skips member merging).
            Expandable: {
              anyOf: [{ type: 'string' }, { type: 'object' }],
              'x-expansionResources': true,
              externalDocs: {}
            },
            // A oneOf hands its fields, `externalDocs` included, to its members.
            PetOrCat: {
              oneOf: [
                { type: 'object', properties: { bark: { type: 'string' } } },
                { type: 'object', properties: { meow: { type: 'string' } } }
              ],
              externalDocs: {}
            }
          }
        }
      })
    )

    assertEquals(logged, [
      invalidExternalDocs('TEST:paths:/pets:get:externalDocs'),
      invalidExternalDocs(
        'TEST:webhooks:newPet:post:externalDocs',
        'Invalid type: Expected string but received 1'
      ),
      invalidExternalDocs('TEST:components:schemas:Pet:externalDocs'),
      invalidExternalDocs('TEST:components:schemas:Expandable:anyOf:externalDocs'),
      invalidExternalDocs('TEST:components:schemas:PetOrCat:oneOf:merged:0:externalDocs'),
      invalidExternalDocs('TEST:components:schemas:PetOrCat:oneOf:merged:1:externalDocs'),
      invalidExternalDocs('TEST:tags:0:externalDocs'),
      invalidExternalDocs('TEST:externalDocs')
    ])

    assertEquals(document.externalDocs, nothing)
    assertEquals(
      document.tags?.map(({ name, externalDocs }) => ({ name, externalDocs })),
      [{ name: 'pets', externalDocs: nothing }]
    )
    assertEquals(
      document.operations.map(({ path, method, externalDocs }) => ({ path, method, externalDocs })),
      [{ path: '/pets', method: 'get', externalDocs: nothing }]
    )
    assertEquals(
      document.webhooks.map(({ name, method, externalDocs }) => ({ name, method, externalDocs })),
      [{ name: 'newPet', method: 'post', externalDocs: nothing }]
    )

    const schemas = new Map(Object.entries(document.components?.schemas ?? {}))
    const pet = schemas.get('Pet')
    const expandable = schemas.get('Expandable')
    const petOrCat = schemas.get('PetOrCat')
    assert(pet !== undefined && !pet.isRef() && pet.type === 'object')
    assert(expandable !== undefined && !expandable.isRef() && expandable.type === 'union')
    assert(petOrCat !== undefined && !petOrCat.isRef() && petOrCat.type === 'union')
    assertEquals(pet.externalDocs, nothing)
    assertEquals(expandable.externalDocs, nothing)
    assertEquals(expandable.members.length, 2)
    assertEquals(petOrCat.members.length, 2)
  })

  Deno.test(`${openapi} valid externalDocs are kept and log nothing`, () => {
    const { document, logged } = parse(
      toDocument(openapi, {
        externalDocs: { url: 'https://example.com', description: 'd' },
        tags: [{ name: 'pets', externalDocs: { url: 'https://example.com/pets' } }]
      })
    )

    assertEquals(logged, [])
    assertEquals(document.externalDocs.map(({ url }) => url), new Present('https://example.com'))
    assertEquals(document.externalDocs.map(({ description }) => description), new Present('d'))
    assertEquals(document.tags?.[0].externalDocs.map(({ url }) => url), new Present('https://example.com/pets'))
  })

  Deno.test(`${openapi} a malformed tag entry is left out with a warning`, () => {
    const { document, logged } = parse(
      toDocument(openapi, {
        tags: [null, 'pets', { name: 1 }, [], { description: 'no name' }, { name: 'cats' }],
        paths: { '/cats': { get: { ...operationWith(undefined), tags: ['pets', 'cats'] } } }
      })
    )

    assertEquals(
      logged,
      [0, 1, 2, 3, 4].map(index => invalidTag(`TEST:tags:${index}`))
    )
    assertEquals(
      document.tags?.map(({ name }) => name),
      ['cats']
    )
    // The operation keeps a tag name whose tag was left out.
    assertEquals(
      document.operations.map(({ tags }) => tags),
      [['pets', 'cats']]
    )
  })

  for (const [label, tags] of [
    ['an object', { name: 'pets' }],
    ['false', false],
    ['null', null]
  ] as const) {
    Deno.test(`${openapi} tags that is ${label} is read as no tags with one warning`, () => {
      const { document, logged } = parse(
        toDocument(openapi, {
          tags,
          paths: { '/pets': { get: operationWith(undefined) } }
        })
      )

      assertEquals(logged, [
        {
          type: 'INVALID_TAG',
          level: 'warning',
          message: '"tags" must be an array; left out',
          location: 'TEST:tags'
        }
      ])
      assertEquals(document.tags, [])
      assertEquals(document.operations.length, 1)
    })
  }

  const operationTagsDocument = (tags: unknown) =>
    toDocument(openapi, {
      paths: { '/pets': { get: { ...operationWith(undefined), tags } } }
    })

  const operationTag = (
    location: string,
    message = '"tags" must be an array; read the string as one tag'
  ): Logged => ({ type: 'INVALID_TAG', level: 'warning', message, location })

  Deno.test(`${openapi} operation tags that is a string is read as one tag`, () => {
    const { document, logged } = parse(operationTagsDocument('ai'))

    assertEquals(logged, [operationTag('TEST:paths:/pets:get:tags')])
    assertEquals(
      document.operations.map(({ tags }) => tags),
      [['ai']]
    )
  })

  Deno.test(`${openapi} webhook tags that is a string is read as one tag`, () => {
    const { document, logged } = parse(
      toDocument(openapi, {
        webhooks: { newPet: { post: { ...operationWith(undefined), tags: 'ai' } } }
      })
    )

    assertEquals(logged, [operationTag('TEST:webhooks:newPet:post:tags')])
    assertEquals(
      document.webhooks.map(({ tags }) => tags),
      [['ai']]
    )
  })

  Deno.test(`${openapi} operation tags that is a string is not split`, () => {
    const { document, logged } = parse(operationTagsDocument('ai, chat'))

    assertEquals(logged, [operationTag('TEST:paths:/pets:get:tags')])
    assertEquals(
      document.operations.map(({ tags }) => tags),
      [['ai, chat']]
    )
  })

  for (const [label, tags] of [
    ['an empty string', ''],
    ['null', null],
    ['false', false],
    ['0', 0],
    ['an object', {}]
  ] as const) {
    Deno.test(`${openapi} operation tags that is ${label} is left out with one warning`, () => {
      const { document, logged } = parse(operationTagsDocument(tags))

      assertEquals(logged, [
        operationTag('TEST:paths:/pets:get:tags', '"tags" must be an array; left out')
      ])
      assertEquals(document.operations.length, 1)
      assertEquals(document.operations[0].tags, [])
    })
  }

  Deno.test(`${openapi} an operation tag that is not a string is left out`, () => {
    const { document, logged } = parse(operationTagsDocument(['pets', 5, null, 'store']))

    assertEquals(
      logged,
      [1, 2].map(index =>
        operationTag(
          `TEST:paths:/pets:get:tags:${index}`,
          'Operation tag is not a string; left out'
        )
      )
    )
    assertEquals(
      document.operations.map(({ tags }) => tags),
      [['pets', 'store']]
    )
  })

  for (const [label, tags] of [
    ['a list of strings', ['pets']],
    ['no tags', undefined]
  ] satisfies [string, string[] | undefined][]) {
    Deno.test(`${openapi} operation with ${label} logs nothing`, () => {
      const { document, logged } = parse(operationTagsDocument(tags))

      assertEquals(logged, [])
      assertEquals(document.operations[0].tags, tags ?? [])
    })
  }

  for (const [label, externalDocs, reason] of [
    ['an empty string', '', 'Invalid type: Expected Object but received ""'],
    ['null', null, 'Invalid type: Expected Object but received null']
  ] as const) {
    Deno.test(`${openapi} externalDocs that is ${label} is left out with one warning`, () => {
      const { document, logged } = parse(toDocument(openapi, { externalDocs }))

      assertEquals(logged, [invalidExternalDocs('TEST:externalDocs', reason)])
      assertEquals(document.externalDocs, nothing)
    })
  }

  Deno.test(`${openapi} an operation description that is an object is left out`, () => {
    const { document, logged } = parse(
      toDocument(openapi, {
        paths: {
          '/a': {
            get: {
              ...operationWith(undefined),
              description: { address: { type: 'string', required: true } }
            }
          }
        }
      })
    )

    assertEquals(logged, [invalidDescription('TEST:paths:/a:get:description', 'description')])
    assertEquals(
      document.operations.map(({ path, method, description }) => ({ path, method, description })),
      [{ path: '/a', method: 'get', description: nothing }]
    )
  })

  Deno.test(`${openapi} a path item summary that is a number is left out`, () => {
    const { document, logged } = parse(
      toDocument(openapi, {
        paths: { '/a': { summary: 5, description: 'kept', get: operationWith(undefined) } }
      })
    )

    assertEquals(logged, [invalidDescription('TEST:paths:/a:summary', 'summary')])
    assertEquals(document.operations.length, 1)
    assertEquals(document.operations[0].pathItem.map(({ summary }) => summary), nothing)
    assertEquals(document.operations[0].pathItem.map(({ description }) => description), new Present('kept'))
  })

  Deno.test(`${openapi} a parameter description that is an array is left out`, () => {
    const { document, logged } = parse(
      toDocument(openapi, {
        paths: {
          '/a': {
            get: {
              ...operationWith(undefined),
              parameters: [
                { name: 'q', in: 'query', description: ['a', 'b'], schema: { type: 'string' } }
              ]
            }
          }
        }
      })
    )

    assertEquals(logged, [
      invalidDescription('TEST:paths:/a:get:parameters:0:description', 'description')
    ])
    const [parameter] = document.operations[0].parameters ?? []
    assert(parameter !== undefined && !parameter.isRef())
    assertEquals(
      { name: parameter.name, description: parameter.description },
      {
        name: 'q',
        description: nothing
      }
    )
  })

  Deno.test(`${openapi} a string description logs nothing`, () => {
    const { document, logged } = parse(
      toDocument(openapi, {
        paths: {
          '/a': {
            summary: 'Path',
            get: { ...operationWith(undefined), summary: 'Get', description: 'Gets a' }
          }
        }
      })
    )

    assertEquals(logged, [])
    assertEquals(document.operations[0].summary, new Present('Get'))
    assertEquals(document.operations[0].description, new Present('Gets a'))
    assertEquals(document.operations[0].pathItem.map(({ summary }) => summary), new Present('Path'))
  })

  Deno.test(`${openapi} every object that is not a schema checks its descriptive fields`, () => {
    const is32 = openapi === '3.2.0'
    const { document, logged } = parse(
      toDocument(openapi, {
        info: { title: 't', version: '0', description: 1 },
        servers: [{ url: '/', description: 2, variables: { v: { default: 'a', description: 3 } } }],
        tags: [{ name: 't', description: 4, ...(is32 ? { summary: 5 } : {}) }],
        paths: {
          '/a': {
            summary: 6,
            description: 7,
            get: {
              operationId: 'getA',
              summary: 8,
              description: 9,
              parameters: [{ name: 'q', in: 'query', description: 10, schema: { type: 'string' } }],
              requestBody: {
                description: 11,
                content: { 'application/json': { schema: { type: 'string' } } }
              },
              responses: {
                '200': {
                  description: 12,
                  ...(is32 ? { summary: 13 } : {}),
                  headers: { 'X-A': { description: 14, schema: { type: 'string' } } },
                  links: { self: { operationId: 'getA', description: 15 } },
                  content: {
                    'application/json': {
                      schema: { type: 'string' },
                      examples: { one: { summary: 16, description: 17, value: 'a' } }
                    }
                  }
                }
              }
            }
          }
        },
        webhooks: {
          newPet: { post: { ...operationWith(undefined), summary: 18, description: 19 } }
        },
        components: {
          securitySchemes: { key: { type: 'apiKey', name: 'k', in: 'header', description: 20 } }
        }
      })
    )

    const response = 'TEST:paths:/a:get:responses:200'

    assertEquals(
      logged.map(({ location }) => location).sort(),
      [
        'TEST:info:description',
        'TEST:servers:0:description',
        'TEST:servers:0:variables:v:description',
        'TEST:tags:0:description',
        ...(is32 ? ['TEST:tags:0:summary'] : []),
        'TEST:paths:/a:summary',
        'TEST:paths:/a:description',
        'TEST:paths:/a:get:summary',
        'TEST:paths:/a:get:description',
        'TEST:paths:/a:get:parameters:0:description',
        'TEST:paths:/a:get:requestBody:description',
        `${response}:description`,
        ...(is32 ? [`${response}:summary`] : []),
        `${response}:headers:X-A:description`,
        `${response}:links:self:description`,
        `${response}:content:application/json:examples:one:summary`,
        `${response}:content:application/json:examples:one:description`,
        'TEST:webhooks:newPet:post:summary',
        'TEST:webhooks:newPet:post:description',
        'TEST:components:securitySchemes:key:description'
      ].sort()
    )
    assert(logged.every(({ type, level }) => type === 'INVALID_DESCRIPTION' && level === 'warning'))
    // Each object is kept without the field.
    assertEquals(document.operations.length, 1)
    assertEquals(document.webhooks.length, 1)
    assertEquals(
      document.tags?.map(({ name }) => name),
      ['t']
    )
    const key = document.components?.securitySchemes?.key
    assert(key !== undefined && !key.isRef())
    assertEquals(key.description, nothing)
  })
}

Deno.test('3.2.0 a malformed tag entry is left out before parents are checked', () => {
  const { document, logged } = parse(
    toDocument('3.2.0', {
      tags: [
        null,
        { name: 'pets' },
        { name: 'cats', parent: 'pets' },
        { name: 'dogs', parent: 'gone' }
      ]
    })
  )

  assertEquals(
    logged.map(({ type, location }) => ({ type, location })),
    [
      { type: 'INVALID_TAG', location: 'TEST:tags:0' },
      { type: 'INVALID_TAG_PARENT', location: 'TEST:tags:3:parent' }
    ]
  )
  assertEquals(
    document.tags?.map(({ name, parent }) => ({ name, parent })),
    [
      { name: 'pets', parent: nothing },
      { name: 'cats', parent: new Present('pets') },
      { name: 'dogs', parent: nothing }
    ]
  )
})
