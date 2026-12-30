import { nothing } from '@/dsl/Nothing.ts'
import { assert, assertEquals, assertStrictEquals, assertThrows } from '@std/assert'
import { emptyArray, emptyRecord } from '@/helpers/empty.ts'
import { OasObject } from '@/oas/object/Object.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { OasString } from '@/oas/string/String.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('the empty record and the empty array are empty and frozen', () => {
  assertEquals(emptyRecord, {})
  assertEquals(emptyArray, [])
  assert(Object.isFrozen(emptyRecord))
  assert(Object.isFrozen(emptyArray))
})

Deno.test('schemas that leave a collection out share one empty collection', () => {
  const first = new OasObject(fillers.OasObject)
  const second = new OasObject(fillers.OasObject)
  const text = new OasString(fillers.OasString)

  assertStrictEquals(first.properties, emptyRecord)
  assertStrictEquals(first.properties, second.properties)
  assertStrictEquals(first.required, emptyArray)
  assertStrictEquals(first.extensionFields, text.extensionFields)
})

Deno.test('an operation that leaves tags and parameters out shares the empty array', () => {
  const operation = new OasOperation({ ...fillers.OasOperation, path: '/pets', method: 'get', pathItem: nothing, responses: {} })

  assertStrictEquals(operation.tags, emptyArray)
  assertStrictEquals(operation.parameters, emptyArray)
})

Deno.test('a collection the caller gives stays the caller\'s own', () => {
  const required = ['id']
  const schema = new OasObject({ ...fillers.OasObject, required })

  assertStrictEquals(schema.required, required)
})

Deno.test('a write to a shared empty collection throws', () => {
  const schema = new OasObject(fillers.OasObject)

  // A cast is the only way to write: the field is typed readonly.
  assertThrows(() => (schema.required as string[]).push('id'), TypeError)
  assertThrows(() => {
    ;(schema.extensionFields as Record<string, unknown>)['x-a'] = 1
  }, TypeError)
  assertEquals(new OasObject(fillers.OasObject).required, [])
})
