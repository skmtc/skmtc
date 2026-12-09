/**
 * The parser and `extractInlineSchemas` give one schema one key. A host can
 * run the step before the parse or leave it out, and the components are the
 * same, but for a schema that the parser merges from others. The step reads
 * an `allOf` member first, so the merged schema has a `$ref` to the member's
 * component. The parser merges first, so the merged schema has a component
 * of its own. A union with `type` next to its `oneOf` is merged into each
 * member in the same way: after the step, the merged member is a second
 * component, with a counter in its key.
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

type DocumentParts = { paths?: Record<string, unknown>; components?: Record<string, unknown> }

/** The parse of a document alone, the step on it, and the parse after the step. */
const toBoth = (openapi: string, { paths = {}, components }: DocumentParts) => {
  const document = { openapi, info: { title: 't', version: '1' }, paths, components }
  const step = extractInlineSchemas({ document: toDocumentObject(document, 'the document') })

  return { alone: toParsed(document), step, after: toParsed(step.document) }
}

const ok = (schema: unknown) => ({ responses: { '200': { description: 'ok', content: json(schema) } } })

/** `Pet` has `kind` from `Base`. Only the parser alone gives it these components. */
const inherited = ['Pet_allOf_properties_kind', 'Pet_allOf_properties_kind_oneOf_0']

/** `Pet` has these from its own `allOf` member. They are schemas of the merged `Pet`, with no position in the document. */
const merged = ['Pet_allOf_properties_owner', 'Pet_allOf_properties_tags', 'Pet_allOf_properties_tags_additionalProperties']

for (const openapi of ['3.1.0', '3.2.0']) {
  Deno.test(`${openapi} a union with a \`null\` member first: the step moves no member whose index is not that of the document`, () => {
    // The parser takes the \`null\` member out, so the two objects are members 0 and 1.
    const p = { anyOf: [{ type: 'null' }, toObject({ a: text }), toObject({ b: text })] }
    const { alone, step, after } = toBoth(openapi, { components: { schemas: { Holder: toObject({ p }) } } })

    assertEquals(step.extracted.map(({ key }) => key), ['Holder_properties_p'])
    assertEquals<unknown>(step.document.components?.schemas?.Holder_properties_p, p)
    assertEquals(alone.keys, ['Holder', 'Holder_properties_p', 'Holder_properties_p_anyOf_0', 'Holder_properties_p_anyOf_1'])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, [])
  })
}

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

  Deno.test(`${openapi} a union in a union: the step moves no member whose index is not that of the document`, () => {
    // The parser reads the three objects as the members of one union.
    const p = { oneOf: [{ oneOf: [toObject({ a: text }), toObject({ b: text })] }, toObject({ c: text })] }
    const { alone, step, after } = toBoth(openapi, { components: { schemas: { Holder: toObject({ p }) } } })

    assertEquals(step.extracted.map(({ key }) => key), ['Holder_properties_p'])
    assertEquals<unknown>(step.document.components?.schemas?.Holder_properties_p, p)
    assertEquals(alone.keys, [
      'Holder',
      'Holder_properties_p',
      'Holder_properties_p_oneOf_0',
      'Holder_properties_p_oneOf_1',
      'Holder_properties_p_oneOf_2'
    ])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, [])
  })

  Deno.test(`${openapi} a component that the parser removes: the step leaves it, and the components are the same`, () => {
    const { alone, step, after } = toBoth(openapi, {
      components: {
        schemas: {
          Broken: toObject({ bad: ref('Missing'), inner: toObject({ a: text }) }),
          Fine: toObject({ inner: toObject({ a: text }) })
        }
      }
    })

    assertEquals(step.extracted.map(({ key }) => key), ['Fine_properties_inner'])
    assertEquals(alone.keys, ['Fine', 'Fine_properties_inner'])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, alone.issues)
  })

  Deno.test(`${openapi} a schema with a parse error stays in place, so the step changes no issue`, () => {
    const { alone, step, after } = toBoth(openapi, {
      paths: { '/users': { get: ok(toObject({ id: text, result: { anyOf: [] } })) } }
    })

    assertEquals(step.extracted, [])
    assertNotEquals(alone.issues, [])
    assertEquals(after.issues, alone.issues)
    assertEquals(after.keys, alone.keys)
  })

  Deno.test(`${openapi} a $ref with percent escapes into a moved schema gets the place that its target moves to`, () => {
    const escaped = '#/paths/~1users~1%7Bid%7D/get/responses/200/content/application~1json/schema/properties/addr'
    const { alone, step, after } = toBoth(openapi, {
      paths: {
        '/users/{id}': { get: ok(toObject({ addr: toObject({ city: text }) })) },
        '/addr': { get: ok({ $ref: escaped }) }
      }
    })

    assertEquals<unknown>(
      step.document.paths['/addr']?.get?.responses['200'],
      ok({ $ref: '#/components/schemas/GetApiUsersIdResponse/properties/addr' }).responses['200']
    )
    assertEquals(alone.issues, [])
    assertEquals(after.issues, [])
    assertEquals(after.keys, alone.keys)
  })

  Deno.test(`${openapi} a $ref into a moved schema keeps a \`%\` below its target as \`%25\``, () => {
    // The trap: a `$ref` is a URI fragment, so a reader decodes a `%` in it. `100%` alone names nothing.
    const { alone, step, after } = toBoth(openapi, {
      paths: {
        '/users': { get: ok(toObject({ '100%': toObject({ city: text }) })) },
        '/rate': { get: ok({ $ref: '#/paths/~1users/get/responses/200/content/application~1json/schema/properties/100%25' }) }
      }
    })

    assertEquals<unknown>(
      step.document.paths['/rate']?.get?.responses['200'],
      ok({ $ref: '#/components/schemas/GetApiUsersResponse/properties/100%25' }).responses['200']
    )
    assertEquals(alone.issues, [])
    assertEquals(after.issues, [])
    assertEquals(after.keys, alone.keys)
  })

  Deno.test(`${openapi} a key with a \`/\`: the step writes a $ref that reads back`, () => {
    const { alone, step, after } = toBoth(openapi, {
      paths: { '/users': { get: { responses: { '404': { $ref: '#/components/responses/errors~1NotFound' } } } } },
      components: { responses: { 'errors/NotFound': { description: 'none', content: json(toObject({ message: text })) } } }
    })

    assertEquals<unknown>(step.document.components?.responses?.['errors/NotFound'], {
      description: 'none',
      content: json({ $ref: '#/components/schemas/errors~1NotFoundResponse' })
    })
    assertEquals(alone.keys, ['errors/NotFoundResponse'])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, [])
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
