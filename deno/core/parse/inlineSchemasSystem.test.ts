/**
 * `parse.inlineSchemas`. With `extract` (the default) the parser makes each
 * inline object, union and enum a component schema. With `keep` each stays
 * at its position, and the document has only the components that its
 * author wrote.
 */

import { assertEquals } from '@std/assert'
import * as log from '@std/log'
import * as v from 'valibot'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'
import { parseSettings } from '@/types/Settings.ts'
import type { SystemSettings } from '@/types/Settings.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const text = { type: 'string' }
const choice = { type: 'string', enum: ['admin', 'user'] }
const toObject = (properties: Record<string, unknown>) => ({ type: 'object', properties })
const json = (schema: unknown) => ({ 'application/json': { schema } })

/** A document with an inline schema in each kind of place. */
const toDocument = (openapi: string) => ({
  openapi,
  info: { title: 't', version: '1' },
  paths: {
    '/users': {
      post: {
        parameters: [{ name: 'sort', in: 'query', schema: choice }],
        requestBody: { content: json(toObject({ name: text, role: choice, address: toObject({ city: text }) })) },
        responses: { '200': { description: 'ok', content: json({ type: 'array', items: toObject({ id: text }) }) } }
      }
    }
  },
  components: {
    schemas: {
      User: toObject({
        owner: toObject({ name: text }),
        kind: { oneOf: [toObject({ a: text }), text] },
        tags: { type: 'object', additionalProperties: toObject({ n: { type: 'integer' } }) }
      }),
      Holder: { type: 'object', oneOf: [ref('A'), ref('B')] },
      A: toObject({ a: text }),
      B: toObject({ b: text }),
      // `same` is a `$ref` to the place of `owner`.
      Deep: toObject({ owner: toObject({ name: text }), same: { $ref: '#/components/schemas/Deep/properties/owner' } })
    }
  }
})

/** `value` through JSON, so a keyword with no value is left out. */
const toPlain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

const parse = (openapi: string, system?: SystemSettings) => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocumentObject(toDocument(openapi), 'the document') },
    logger: log.getLogger(),
    silent: true,
    system
  })
  const parsed = context.parse(new StackTrail(['parse']))
  const schemas = parsed.value.components?.schemas ?? {}

  return {
    keys: Object.keys(schemas).toSorted(),
    schemas: Object.fromEntries(Object.entries(schemas).map(([key, schema]) => [key, toPlain(toJsonSchema(schema))])),
    body: parsed.value.operations[0]?.toRequestBody(({ schema }) => (schema.isRef() ? schema.refName : schema.type)),
    issues: context.issues.map(({ type, location }) => `${type} ${location}`)
  }
}

const closed = (properties: Record<string, unknown>) => ({ ...toObject(properties), additionalProperties: false })

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} parse.inlineSchemas keep: the components are those of the document, and each inline schema is at its position`, () => {
    const { keys, schemas, body, issues } = parse(openapi, { inlineSchemas: 'keep' })

    assertEquals(keys, ['A', 'B', 'Deep', 'Holder', 'User'])
    assertEquals(schemas.User, closed({
      owner: closed({ name: text }),
      kind: { oneOf: [closed({ a: text }), text] },
      tags: { type: 'object', additionalProperties: closed({ n: { type: 'integer' } }) }
    }))
    assertEquals(body, 'object')
    assertEquals(issues, [])
  })

  Deno.test(`${openapi} parse.inlineSchemas keep: a $ref to a place inside a schema still reads that place`, () => {
    const { schemas, issues } = parse(openapi, { inlineSchemas: 'keep' })

    assertEquals(schemas.Deep, closed({ owner: closed({ name: text }), same: { $ref: '#/components/schemas/Deep/properties/owner' } }))
    assertEquals(issues, [])
  })

  Deno.test(`${openapi} parse.inlineSchemas keep: a union of refs with \`type\` next to it refers to its members`, () => {
    // The trap: before #679 the merge read each target, and with `keep` the union held two copies in place.
    assertEquals(parse(openapi, { inlineSchemas: 'keep' }).schemas.Holder, { oneOf: [ref('A'), ref('B')] })
  })

  Deno.test(`${openapi} parse.inlineSchemas extract is the default: each inline object, union and enum is a component`, () => {
    const byDefault = parse(openapi)
    const extract = parse(openapi, { inlineSchemas: 'extract' })

    assertEquals(extract.keys, byDefault.keys)
    assertEquals(extract.schemas, byDefault.schemas)
    assertEquals(byDefault.body, 'CreateApiUsersBody')
    assertEquals(byDefault.keys, [
      'A',
      'B',
      'CreateApiUsersBody',
      'CreateApiUsersBody_properties_address',
      'CreateApiUsersBody_properties_role',
      'CreateApiUsersResponse_items',
      'CreateApiUsersSortParam',
      'Deep',
      'Holder',
      'User',
      'User_properties_kind',
      'User_properties_kind_oneOf_0',
      'User_properties_owner',
      'User_properties_tags',
      'User_properties_tags_additionalProperties'
    ])
  })
}

Deno.test('parse.inlineSchemas takes extract and keep, and refuses another value', () => {
  assertEquals(v.safeParse(parseSettings, { inlineSchemas: 'extract' }).success, true)
  assertEquals(v.safeParse(parseSettings, { inlineSchemas: 'keep' }).success, true)
  assertEquals(v.safeParse(parseSettings, { inlineSchemas: 'inline' }).success, false)
})
