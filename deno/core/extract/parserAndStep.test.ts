/**
 * The parser and `extractInlineSchemas` give one schema one key. A host can
 * run the step before the parse or leave it out, and the components are the
 * same, but for one case: a schema that an `allOf` member gives. The step
 * reads the member first, so the merged schema has a `$ref` to the member's
 * component. The parser merges first, so the merged schema has a component
 * of its own.
 */

import { assertEquals, assertNotEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { extractInlineSchemas } from '@/extract/extractInlineSchemas.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const text = { type: 'string' }
const toObject = (properties: Record<string, unknown>) => ({ type: 'object', properties })
const choice = { type: 'string', enum: ['a', 'b'] }
const json = (schema: unknown) => ({ 'application/json': { schema } })

/** A document with an inline schema in each kind of place. */
const toDocument = (openapi: string): Record<string, unknown> => ({
  openapi,
  info: { title: 't', version: '1' },
  paths: {
    '/users/{id}': {
      parameters: [{ name: 'trace', in: 'header', schema: choice }],
      get: {
        parameters: [
          { name: 'status', in: 'query', schema: choice },
          { name: 'filter', in: 'query', content: json(toObject({ by: choice })) },
          { $ref: '#/components/parameters/Sort' }
        ],
        responses: {
          '200': {
            description: 'ok',
            headers: { 'X-Rate': { schema: choice } },
            content: json({ type: 'array', items: toObject({ id: text }) })
          },
          '404': { $ref: '#/components/responses/NotFound' }
        }
      },
      post: {
        requestBody: {
          content: { ...json(toObject({ name: text })), 'text/csv': { schema: toObject({ row: text }) } }
        },
        responses: {
          '201': { description: 'made', content: json(toObject({ id: text })) },
          '400': { description: 'bad', content: json(toObject({ message: text })) }
        }
      }
    }
  },
  components: {
    parameters: { Sort: { name: 'sort', in: 'query', schema: choice } },
    headers: { Rate: { schema: choice } },
    requestBodies: { User: { content: json(toObject({ name: text })) } },
    responses: {
      NotFound: { description: 'none', headers: { 'X-Why': { schema: choice } }, content: json(toObject({ message: text })) }
    },
    schemas: {
      Base: toObject({ kind: { oneOf: [toObject({ a: text }), text] } }),
      Pet: { allOf: [ref('Base'), toObject({ owner: toObject({ name: text }), tags: { type: 'object', additionalProperties: choice } })] },
      // A key that the body of `POST /users/{id}` wants: that one gets a counter.
      CreateApiUsersIdBody: toObject({ taken: text })
    }
  }
})

/** The keys of the component schemas of the parsed document, and the issues of the parse. */
const toParsed = (document: unknown) => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocumentObject(document, 'the document') },
    logger: log.getLogger(),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['parse']))

  return {
    keys: Object.keys(parsed.value.components?.schemas ?? {}).toSorted(),
    issues: context.issues.map(({ type, location }) => `${type} ${location}`)
  }
}

/** `Pet` has `kind` from `Base`. Only the parser alone gives it these components. */
const inherited = ['Pet_allOf_properties_kind', 'Pet_allOf_properties_kind_oneOf_0']

/** `Pet` has these from its own `allOf` member. They are schemas of the merged `Pet`, with no position in the document. */
const merged = ['Pet_allOf_properties_owner', 'Pet_allOf_properties_tags', 'Pet_allOf_properties_tags_additionalProperties']

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} the parser alone and the step before the parser give the same components`, () => {
    const document = toDocument(openapi)
    const alone = toParsed(document)
    const step = extractInlineSchemas({ document: toDocumentObject(document, 'the document') })
    const after = toParsed(step.document)

    assertEquals(alone.keys, [...after.keys, ...inherited].toSorted())
    assertEquals(alone.issues, [])
    assertEquals(after.issues, [])
    // The step moved each schema that has a position in the document. The
    // parser still makes the schemas of a merged `allOf` components.
    assertEquals(after.keys, [...Object.keys(step.document.components?.schemas ?? {}), ...merged].toSorted())
    assertNotEquals(step.extracted, [])
  })

  Deno.test(`${openapi} each kind of place has its key`, () => {
    assertEquals(toParsed(toDocument(openapi)).keys, [
      'ApiUsersIdTraceParam',
      'Base',
      'Base_properties_kind',
      'Base_properties_kind_oneOf_0',
      'CreateApiUsersId400Response',
      'CreateApiUsersIdBody',
      'CreateApiUsersIdBody2',
      'CreateApiUsersIdBodyTextCsv',
      'CreateApiUsersIdResponse',
      'GetApiUsersIdFilterParam',
      'GetApiUsersIdFilterParam_properties_by',
      'GetApiUsersIdResponseXRateHeader',
      'GetApiUsersIdResponse_items',
      'GetApiUsersIdStatusParam',
      'NotFoundResponse',
      'NotFoundResponseXWhyHeader',
      'Pet',
      // `kind` is from `Base`: the merged schema has its own components.
      'Pet_allOf_properties_kind',
      'Pet_allOf_properties_kind_oneOf_0',
      'Pet_allOf_properties_owner',
      'Pet_allOf_properties_tags',
      'Pet_allOf_properties_tags_additionalProperties',
      'RateHeader',
      'SortParam',
      'UserBody'
    ])
  })
}
