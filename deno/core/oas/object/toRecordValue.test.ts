/** The map part of an object, `toRecordValue()` and `isClosed`, in each version of OpenAPI. */
import { assert, assertEquals, assertNotStrictEquals, assertStrictEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { Nothing, nothing, Present } from '@/dsl/Nothing.ts'
import { OasObject } from '@/oas/object/Object.ts'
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

/** The value schema of an object that has a map part. */
const toValue = (object: OasObject) => {
  const value = object.toRecordValue()
  assert(!Nothing.is(value))

  return value.inner
}

versions.forEach(openapi => {
  Deno.test(`toRecordValue and isClosed - each form of additionalProperties, in ${openapi}`, async t => {
    const schemas = parseSchemas(openapi, {
      Name: { type: 'string' },
      Absent: { type: 'object' },
      Closed: { type: 'object', additionalProperties: false },
      Any: { type: 'object', additionalProperties: true },
      Empty: { type: 'object', additionalProperties: {} },
      Typed: { type: 'object', additionalProperties: { type: 'integer' } },
      Named: { type: 'object', additionalProperties: { $ref: `${base}/Name` } }
    })

    await t.step('absent: no map part, and not closed', () => {
      const object = toObject(schemas.get('Absent'))

      assertStrictEquals(object.toRecordValue(), nothing)
      assertEquals(object.isClosed, false)
    })

    await t.step('false: no map part, and closed', () => {
      const object = toObject(schemas.get('Closed'))

      assertStrictEquals(object.toRecordValue(), nothing)
      assertEquals(object.isClosed, true)
    })

    await t.step('true: an unknown schema at the keyword, the same one on each call', () => {
      const object = toObject(schemas.get('Any'))
      const value = toValue(object)

      assertEquals(value.type, 'unknown')
      assertEquals(value.stackTrail.toSchemaPointer(), `${base}/Any/additionalProperties`)
      assertStrictEquals(toValue(object), value)
      assertEquals(object.isClosed, false)
    })

    await t.step('an empty schema: the unknown schema that the parser made, equal to the one of true', () => {
      const object = toObject(schemas.get('Empty'))
      const value = toValue(object)
      const ofTrue = toValue(toObject(schemas.get('Any')))

      assertStrictEquals(value, object.additionalProperties)
      assertEquals(value.stackTrail.toSchemaPointer(), `${base}/Empty/additionalProperties`)
      assertEquals(JSON.stringify(value), JSON.stringify(ofTrue))
      assertEquals(object.isClosed, false)
    })

    await t.step('a schema, and a ref: the value as it is', () => {
      const typed = toObject(schemas.get('Typed'))
      const named = toObject(schemas.get('Named'))

      assertEquals(toValue(typed).type, 'integer')
      assertStrictEquals(toValue(typed), typed.additionalProperties)
      assertEquals(toValue(named).type, 'ref')
      assertStrictEquals(toValue(named), named.additionalProperties)
      assertEquals([typed.isClosed, named.isClosed], [false, false])
    })
  })
})

Deno.test('toRecordValue - it changes neither the field, the JSON nor the equality of the object', () => {
  const toOpen = () => new OasObject({ ...fillers.OasObject, additionalProperties: true })
  const read = toOpen()
  const before = JSON.stringify(read)
  read.toRecordValue()

  assertEquals(read.additionalProperties, true)
  assertEquals(JSON.stringify(read), before)
  assertEquals(read, toOpen())
})

Deno.test('toRecordValue - an object that no document has gives a value with no position', () => {
  const object = new OasObject({ ...fillers.OasObject, additionalProperties: true })

  assertEquals(toValue(object).stackTrail.isEmpty(), true)
})

Deno.test('toRecordValue - a property added or removed keeps the map part', () => {
  const schema = new OasString(fillers.OasString)
  const closed = new OasObject({ ...fillers.OasObject, additionalProperties: false })
  const open = new OasObject({ ...fillers.OasObject, additionalProperties: schema })

  assertEquals(closed.addProperty({ name: 'a', schema }).isClosed, true)
  assertEquals(open.addProperty({ name: 'a', schema }).removeProperty('a').toRecordValue(), new Present(schema))
})

// The trap: the copy that `resolve()` makes has the position of the target,
// which has no such keyword.
Deno.test('toRecordValue - true next to a $ref is at the reference, not in the target', () => {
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
  assertStrictEquals(target.toRecordValue(), nothing)
})
