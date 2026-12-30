/** `additionalProperties` of an object, in each version of OpenAPI. */
import { assert, assertEquals, assertNotEquals, assertNotStrictEquals, assertStrictEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { Nothing, nothing, Present } from '@/dsl/Nothing.ts'
import { OasObject } from '@/oas/object/Object.ts'
import { toAdditionalProperties } from '@/oas/object/toAdditionalProperties.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import { OasString } from '@/oas/string/String.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { fillers } from '@/testing/mod.ts'

const versions = ['3.0.3', '3.1.0', '3.2.0']

const base = '#/components/schemas'

/** The component schemas of a document with these schemas. */
const parseSchemas = (openapi: string, schemas: Record<string, unknown>) => {
  const context = new ParseContext({
    input: {
      type: 'oas',
      value: toDocumentObject({ openapi, info: { title: 'Maps', version: '1' }, paths: {}, components: { schemas } }, 'maps')
    },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  return new Map(Object.entries(context.parse(new StackTrail([])).value.components?.schemas ?? {}))
}

const toObject = (schema: OasSchema | OasRef<'schema'> | undefined): OasObject => {
  const resolved = schema?.resolve()
  assert(resolved instanceof OasObject)

  return resolved
}

/** The schema of the other keys of an object that has one. */
const toValue = (object: OasObject) => {
  assert(!Nothing.is(object.additionalProperties))

  return object.additionalProperties.inner
}

/** The JSON of an object, read back. */
const toWrittenJson = (object: OasObject): Record<string, unknown> => JSON.parse(JSON.stringify(object))

/** The JSON of a schema with no keyword. */
const unknownJson = { oasType: 'schema', type: 'unknown', extensionFields: {} }

versions.forEach(openapi => {
  Deno.test(`additionalProperties - the field and the written JSON of each form, in ${openapi}`, async t => {
    const schemas = parseSchemas(openapi, {
      Name: { type: 'string' },
      Absent: { type: 'object' },
      Closed: { type: 'object', additionalProperties: false },
      Any: { type: 'object', additionalProperties: true },
      Empty: { type: 'object', additionalProperties: {} },
      Typed: { type: 'object', additionalProperties: { type: 'integer' } },
      Named: { type: 'object', additionalProperties: { $ref: `${base}/Name` } }
    })

    await t.step('absent: nothing, and not written', () => {
      const object = toObject(schemas.get('Absent'))

      assertStrictEquals(object.additionalProperties, nothing)
      assertEquals('additionalProperties' in toWrittenJson(object), false)
    })

    await t.step('false: nothing, and written as false', () => {
      const object = toObject(schemas.get('Closed'))

      assertStrictEquals(object.additionalProperties, nothing)
      assertEquals(toWrittenJson(object).additionalProperties, false)
    })

    await t.step('true: an unknown schema at the keyword, and written as true', () => {
      const object = toObject(schemas.get('Any'))
      const value = toValue(object)

      assertEquals(value.type, 'unknown')
      assertEquals(value.stackTrail.toSchemaPointer(), `${base}/Any/additionalProperties`)
      assertEquals(toWrittenJson(object).additionalProperties, true)
    })

    await t.step('an empty schema: an unknown schema equal to the one of true, and written as a schema', () => {
      const object = toObject(schemas.get('Empty'))
      const value = toValue(object)

      assertEquals(value.stackTrail.toSchemaPointer(), `${base}/Empty/additionalProperties`)
      assertEquals(JSON.stringify(value), JSON.stringify(toValue(toObject(schemas.get('Any')))))
      assertEquals(toWrittenJson(object).additionalProperties, unknownJson)
    })

    await t.step('a schema: the schema, and written as it is', () => {
      const object = toObject(schemas.get('Typed'))
      const value = toValue(object)

      assertEquals(value.type, 'integer')
      assertEquals(toWrittenJson(object).additionalProperties, JSON.parse(JSON.stringify(value)))
    })

    await t.step('a ref: the ref, and written as it is', () => {
      const object = toObject(schemas.get('Named'))

      assertEquals(toValue(object).type, 'ref')
      assertEquals(toWrittenJson(object).additionalProperties, { $ref: `${base}/Name` })
    })
  })
})

Deno.test('additionalProperties - an object that code builds with none has nothing', () => {
  assertStrictEquals(new OasObject(fillers.OasObject).additionalProperties, nothing)
})

Deno.test('additionalProperties - a property added or removed keeps the field and the written JSON', () => {
  const schema = new OasString(fillers.OasString)
  const toChanged = (written: boolean) =>
    new OasObject({
      ...fillers.OasObject,
      ...toAdditionalProperties({ written: new Present(written), stackTrail: new StackTrail([]) })
    })
      .addProperty({ name: 'a', schema })
      .addProperty({ name: 'b', schema })
      .removeProperty('a')
  const open = new OasObject({ ...fillers.OasObject, additionalProperties: new Present(schema) })

  assertStrictEquals(toChanged(false).additionalProperties, nothing)
  assertEquals(toWrittenJson(toChanged(false)).additionalProperties, false)
  assertEquals(toValue(toChanged(true)).type, 'unknown')
  assertEquals(toWrittenJson(toChanged(true)).additionalProperties, true)
  assertStrictEquals(toValue(open.addProperty({ name: 'a', schema }).removeProperty('a')), schema)
})

// The trap: the copy that `resolve()` makes has the position of the target,
// which has no such keyword.
Deno.test('additionalProperties - true next to a $ref is at the reference, not in the target', () => {
  const schemas = parseSchemas('3.1.0', {
    Base: { type: 'object', properties: { a: { type: 'string' } } },
    Holder: { type: 'object', properties: { open: { $ref: `${base}/Base`, additionalProperties: true } } }
  })
  const property = toObject(schemas.get('Holder')).properties.open
  assert(property.isRef())
  const open = toObject(property)
  const target = toObject(schemas.get('Base'))

  assertNotStrictEquals(open, target)
  assertEquals(toValue(open).stackTrail.toSchemaPointer(), property.stackTrail.toSchemaPointer())
  assertEquals(property.additionalProperties, open.additionalProperties)
  assertEquals(toWrittenJson(open).additionalProperties, true)
  assertStrictEquals(target.additionalProperties, nothing)
})

// The trap: `false` gives `nothing`, and `nothing` next to a `$ref` keeps the
// keyword of the target.
Deno.test('additionalProperties - false next to a $ref closes a target that is open', () => {
  const schemas = parseSchemas('3.1.0', {
    Open: { type: 'object', additionalProperties: { type: 'integer' } },
    Holder: {
      type: 'object',
      properties: {
        closed: { $ref: `${base}/Open`, additionalProperties: false },
        described: { $ref: `${base}/Open`, description: 'Counts' }
      }
    }
  })
  const { closed, described } = toObject(schemas.get('Holder')).properties
  assert(closed.isRef() && described.isRef())

  assertStrictEquals(closed.additionalProperties, nothing)
  assertEquals(closed.hasValueSiblings(), true)
  assertStrictEquals(toObject(closed).additionalProperties, nothing)
  assertEquals(toWrittenJson(toObject(closed)).additionalProperties, false)
  assertEquals(toValue(toObject(described)).type, 'integer')
})

Deno.test('additionalProperties - an object with false is not equal to one with none', () => {
  const closed = toAdditionalProperties({ written: new Present(false), stackTrail: new StackTrail([]) })

  assertNotEquals(new OasObject({ ...fillers.OasObject, ...closed }), new OasObject(fillers.OasObject))
})
