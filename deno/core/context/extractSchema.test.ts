/**
 * What `ParseContext.extractSchema` makes a component, and what it leaves
 * where it is: a `$ref` with keywords next to it, and a wrapper around a `$ref`.
 */

import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { extractInlineSchemas } from '@/extract/extractInlineSchemas.ts'

const toDocument = (openapi: string, schemas: OpenAPIV3.ComponentsObject['schemas']): OpenAPIV3.Document => ({
  openapi,
  info: { title: 't', version: '1' },
  paths: {},
  components: { schemas }
})

const parse = (document: OpenAPIV3.Document) => {
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))
  assert(parsed.type === 'oas')

  return {
    schemas: new Map<string, OasSchema | OasRef<'schema'>>(Object.entries(parsed.value.components?.schemas ?? {})),
    names: Object.keys(parsed.value.components?.schemas ?? {}).sort(),
    issues: context.issues.map(issue => `${issue.type} ${issue.location}`)
  }
}

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} a $ref with keywords next to it stays a ref to its component`, () => {
    const pet: OpenAPIV3.SchemaObject = { type: 'object', properties: { name: { type: 'string' } } }
    // A `$ref` and a `type` in one schema: the input type has no such schema.
    const withType = JSON.parse(`{ "$ref": "#/components/schemas/Pet", "type": "object" }`)
    const { schemas, names } = parse(
      toDocument(openapi, { Pet: pet, Owner: { type: 'object', properties: { pet: withType } } })
    )

    assertEquals(names, ['Owner', 'Pet'])

    const owner = schemas.get('Owner')
    assert(owner && !owner.isRef() && owner.type === 'object')

    const property = owner.properties?.pet
    assert(property?.isRef())
    assertEquals(property.$ref, '#/components/schemas/Pet')
  })

  const wrappers: Record<string, OpenAPIV3.SchemaObject> = {
    'anyOf with an object and null': JSON.parse(`{ "anyOf": [{ "type": "object", "properties": { "a": { "type": "string" } } }, { "type": "null" }] }`),
    'oneOf with one object': { oneOf: [{ type: 'object', properties: { a: { type: 'string' } } }] },
    'allOf with one object': { allOf: [{ type: 'object', properties: { a: { type: 'string' } } }] },
    'anyOf with an enum and null': JSON.parse(`{ "anyOf": [{ "type": "string", "enum": ["a", "b"] }, { "type": "null" }] }`)
  }

  for (const [name, wrapper] of Object.entries(wrappers)) {
    Deno.test(`${openapi} ${name} is one component, in the parser and after the step`, () => {
      const toHolder = () => toDocument(openapi, { Holder: { type: 'object', properties: { p: structuredClone(wrapper) } } })
      const alone = parse(toHolder())
      const { document } = extractInlineSchemas({ document: toHolder() })
      const afterStep = parse(document)

      assertEquals(alone.names, ['Holder', 'Holder_properties_p'])
      assertEquals(afterStep.names, alone.names)

      const holder = alone.schemas.get('Holder')
      assert(holder && !holder.isRef() && holder.type === 'object')

      const property = holder.properties?.p
      assert(property?.isRef())
      assertEquals(property.$ref, '#/components/schemas/Holder_properties_p')
      assert(!alone.schemas.get('Holder_properties_p')?.isRef())
    })
  }

  Deno.test(`${openapi} a wrapper around a $ref stays where it is`, () => {
    const pet: OpenAPIV3.SchemaObject = { type: 'object', properties: { name: { type: 'string' } } }
    const { names } = parse(
      toDocument(openapi, {
        Pet: pet,
        Owner: { type: 'object', properties: { pet: { oneOf: [{ $ref: '#/components/schemas/Pet' }] } } }
      })
    )

    assertEquals(names, ['Owner', 'Pet'])
  })
}
