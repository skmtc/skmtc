import { toJsonSchema } from '@/test/toJsonSchema.ts'
import { nothing } from '@/dsl/Nothing.ts'
import { assertEquals, assertStrictEquals } from '@std/assert'
import { OasBoolean } from './Boolean.ts'
import type * as v from 'valibot'
import { assertType, type IsExact } from '@std/testing/types'
import { oasBooleanData, type OasBooleanData } from '@/oas/boolean/boolean-types.ts'
import { Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('OasBoolean - constructor with no arguments (default values)', () => {
  const bool = new OasBoolean(fillers.OasBoolean)

  assertEquals(bool.oasType, 'schema')
  assertEquals(bool.type, 'boolean')
  assertEquals(bool.title, nothing)
  assertEquals(bool.description, nothing)
  assertEquals(bool.nullable, undefined)
  assertEquals(bool.extensionFields, {})
  assertEquals(bool.example, nothing)
  assertEquals(bool.enums, nothing)
  assertEquals(bool.default, nothing)
  assertEquals(bool.readOnly, undefined)
  assertEquals(bool.writeOnly, undefined)
  assertEquals(bool.deprecated, undefined)
})

Deno.test('OasBoolean - constructor with title and description', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    title: new Present('Active Flag'),
    description: new Present('Indicates whether the item is active')
  })

  assertEquals(bool.title, new Present('Active Flag'))
  assertEquals(bool.description, new Present('Indicates whether the item is active'))
  assertEquals(bool.type, 'boolean')
})

Deno.test('OasBoolean - constructor with nullable=true', () => {
  const bool = new OasBoolean<true>({
    ...fillers.OasBoolean,
    nullable: true,
    example: new Present(null),
    default: new Present(null),
    enums: new Present([true, false, null])
  })

  assertEquals(bool.nullable, true)
  assertEquals(bool.example, new Present(null))
  assertEquals(bool.default, new Present(null))
  assertEquals(bool.enums, new Present([true, false, null]))
})

Deno.test('OasBoolean - constructor with nullable=false', () => {
  const bool = new OasBoolean<false>({
    ...fillers.OasBoolean,
    nullable: false,
    example: new Present(true),
    default: new Present(false)
  })

  assertEquals(bool.nullable, false)
  assertEquals(bool.example, new Present(true))
  assertEquals(bool.default, new Present(false))
})

Deno.test('OasBoolean - constructor with example', () => {
  const boolTrue = new OasBoolean({ ...fillers.OasBoolean, example: new Present(true) })
  const boolFalse = new OasBoolean({ ...fillers.OasBoolean, example: new Present(false) })

  assertEquals(boolTrue.example, new Present(true))
  assertEquals(boolFalse.example, new Present(false))
})

Deno.test('OasBoolean - constructor with enums', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    enums: new Present([true, false])
  })

  assertEquals(bool.enums, new Present([true, false]))
})

Deno.test('OasBoolean - constructor with default value', () => {
  const boolTrue = new OasBoolean({ ...fillers.OasBoolean, default: new Present(true) })
  const boolFalse = new OasBoolean({ ...fillers.OasBoolean, default: new Present(false) })

  assertEquals(boolTrue.default, new Present(true))
  assertEquals(boolFalse.default, new Present(false))
})

Deno.test('OasBoolean - constructor with all fields', () => {
  const bool = new OasBoolean({
    title: new Present('Enabled'),
    description: new Present('Feature enabled flag'),
    nullable: false,
    example: new Present(true),
    enums: new Present([true, false]),
    default: new Present(false),
    readOnly: true,
    writeOnly: false,
    deprecated: true,
    extensionFields: { 'x-custom': 'value' }
  })

  assertEquals(bool.title, new Present('Enabled'))
  assertEquals(bool.description, new Present('Feature enabled flag'))
  assertEquals(bool.nullable, false)
  assertEquals(bool.example, new Present(true))
  assertEquals(bool.enums, new Present([true, false]))
  assertEquals(bool.default, new Present(false))
  assertEquals(bool.readOnly, true)
  assertEquals(bool.writeOnly, false)
  assertEquals(bool.deprecated, true)
  assertEquals(bool.extensionFields, { 'x-custom': 'value' })
})

Deno.test('OasBoolean - oasType property is always "schema"', () => {
  const bool1 = new OasBoolean(fillers.OasBoolean)
  const bool2 = new OasBoolean({ ...fillers.OasBoolean, title: new Present('Test') })
  const bool3 = new OasBoolean({ ...fillers.OasBoolean, nullable: true })

  assertEquals(bool1.oasType, 'schema')
  assertEquals(bool2.oasType, 'schema')
  assertEquals(bool3.oasType, 'schema')
})

Deno.test('OasBoolean - type property is always "boolean"', () => {
  const bool1 = new OasBoolean(fillers.OasBoolean)
  const bool2 = new OasBoolean({ ...fillers.OasBoolean, example: new Present(true) })
  const bool3 = new OasBoolean({ ...fillers.OasBoolean, enums: new Present([true, false]) })

  assertEquals(bool1.type, 'boolean')
  assertEquals(bool2.type, 'boolean')
  assertEquals(bool3.type, 'boolean')
})

Deno.test('OasBoolean - isRef() always returns false', () => {
  const bool1 = new OasBoolean(fillers.OasBoolean)
  const bool2 = new OasBoolean({ ...fillers.OasBoolean, title: new Present('Test') })
  const bool3 = new OasBoolean({ ...fillers.OasBoolean, nullable: true })

  assertEquals(bool1.isRef(), false)
  assertEquals(bool2.isRef(), false)
  assertEquals(bool3.isRef(), false)
})

Deno.test('OasBoolean - resolve() returns itself', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    title: new Present('Active'),
    example: new Present(true)
  })
  const resolved = bool.resolve()

  assertStrictEquals(resolved, bool)
  assertEquals(resolved.title, new Present('Active'))
  assertEquals(resolved.example, new Present(true))
})

Deno.test('OasBoolean - resolveOnce() returns itself', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    description: new Present('Flag'),
    default: new Present(false)
  })
  const resolved = bool.resolveOnce()

  assertStrictEquals(resolved, bool)
  assertEquals(resolved.description, new Present('Flag'))
  assertEquals(resolved.default, new Present(false))
})

Deno.test('OasBoolean - toJsonSchema() with minimal fields', () => {
  const bool = new OasBoolean(fillers.OasBoolean)

  const jsonSchema = toJsonSchema(bool)

  assertEquals(jsonSchema, {
    type: 'boolean',
    title: undefined,
    description: undefined,
    nullable: undefined,
    example: undefined,
    examples: undefined,
    enum: undefined,
    default: undefined,
    readOnly: undefined,
    writeOnly: undefined,
    deprecated: undefined
  })
})

Deno.test('OasBoolean - toJsonSchema() with title and description', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    title: new Present('Active'),
    description: new Present('Is active')
  })

  const jsonSchema = toJsonSchema(bool)

  assertEquals(jsonSchema.type, 'boolean')
  assertEquals(jsonSchema.title, 'Active')
  assertEquals(jsonSchema.description, 'Is active')
})

Deno.test('OasBoolean - toJsonSchema() with nullable=true', () => {
  const bool = new OasBoolean<true>({
    ...fillers.OasBoolean,
    nullable: true
  })

  const jsonSchema = toJsonSchema(bool)

  assertEquals(jsonSchema.type, 'boolean')
  assertEquals(jsonSchema.nullable, true)
})

Deno.test('OasBoolean - toJsonSchema() with example value', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    example: new Present(true)
  })

  const jsonSchema = toJsonSchema(bool)

  assertEquals(jsonSchema.type, 'boolean')
  assertEquals(jsonSchema.example, true)
})

Deno.test('OasBoolean - toJsonSchema() with enums', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    enums: new Present([true, false])
  })

  const jsonSchema = toJsonSchema(bool)

  assertEquals(jsonSchema.type, 'boolean')
  assertEquals(jsonSchema.enum, [true, false])
})

Deno.test('OasBoolean - toJsonSchema() with default value', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    default: new Present(false)
  })

  const jsonSchema = toJsonSchema(bool)

  assertEquals(jsonSchema.type, 'boolean')
  assertEquals(jsonSchema.default, false)
})

Deno.test('OasBoolean - toJsonSchema() with readOnly, writeOnly, deprecated', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    readOnly: true,
    writeOnly: false,
    deprecated: true
  })

  const jsonSchema = toJsonSchema(bool)

  assertEquals(jsonSchema.type, 'boolean')
  assertEquals(jsonSchema.readOnly, true)
  assertEquals(jsonSchema.writeOnly, false)
  assertEquals(jsonSchema.deprecated, true)
})

Deno.test('OasBoolean - toJsonSchema() excludes extensionFields', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    extensionFields: {
      'x-custom': 'value',
      'x-internal': true
    }
  })

  const jsonSchema = toJsonSchema(bool)

  assertEquals(jsonSchema.hasOwnProperty('extensionFields'), false)
  assertEquals((jsonSchema as any)['x-custom'], undefined)
  assertEquals((jsonSchema as any)['x-internal'], undefined)
})

Deno.test('OasBoolean - example can be true', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    example: new Present(true)
  })

  assertEquals(bool.example, new Present(true))
  assertEquals(toJsonSchema(bool).example, true)
})

Deno.test('OasBoolean - example can be false', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    example: new Present(false)
  })

  assertEquals(bool.example, new Present(false))
  assertEquals(toJsonSchema(bool).example, false)
})

Deno.test('OasBoolean - an example that is left out is nothing', () => {
  const bool = new OasBoolean(fillers.OasBoolean)

  assertEquals(bool.example, nothing)
  assertEquals(toJsonSchema(bool).example, undefined)
})

Deno.test('OasBoolean - example can be null when nullable=true', () => {
  const bool = new OasBoolean<true>({
    ...fillers.OasBoolean,
    nullable: true,
    example: new Present(null)
  })

  assertEquals(bool.example, new Present(null))
  assertEquals(toJsonSchema(bool).example, null)
})

Deno.test('OasBoolean - enums with [true, false] values', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    enums: new Present([true, false])
  })

  assertEquals(bool.enums, new Present([true, false]))
  assertEquals(toJsonSchema(bool).enum, [true, false])
})

Deno.test('OasBoolean - enums with [true, false, null] when nullable=true', () => {
  const bool = new OasBoolean<true>({
    ...fillers.OasBoolean,
    nullable: true,
    enums: new Present([true, false, null])
  })

  assertEquals(bool.enums, new Present([true, false, null]))
  assertEquals(toJsonSchema(bool).enum, [true, false, null])
})

Deno.test('OasBoolean - default value can be true', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    default: new Present(true)
  })

  assertEquals(bool.default, new Present(true))
  assertEquals(toJsonSchema(bool).default, true)
})

Deno.test('OasBoolean - default value can be false', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    default: new Present(false)
  })

  assertEquals(bool.default, new Present(false))
  assertEquals(toJsonSchema(bool).default, false)
})

Deno.test('OasBoolean - default value can be undefined', () => {
  const bool = new OasBoolean(fillers.OasBoolean)

  assertEquals(bool.default, nothing)
  assertEquals(toJsonSchema(bool).default, undefined)
})

Deno.test('OasBoolean - default value can be null when nullable=true', () => {
  const bool = new OasBoolean<true>({
    ...fillers.OasBoolean,
    nullable: true,
    default: new Present(null)
  })

  assertEquals(bool.default, new Present(null))
  assertEquals(toJsonSchema(bool).default, null)
})

Deno.test('OasBoolean - empty enums array', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    enums: new Present([])
  })

  assertEquals(bool.enums, new Present([]))
  assertEquals(toJsonSchema(bool).enum, [])
})

Deno.test('OasBoolean - empty extensionFields object', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    extensionFields: {}
  })

  assertEquals(bool.extensionFields, {})
})

Deno.test('OasBoolean - multiple instances are independent', () => {
  const bool1 = new OasBoolean({
    ...fillers.OasBoolean,
    title: new Present('Boolean 1'),
    example: new Present(true)
  })
  const bool2 = new OasBoolean({
    ...fillers.OasBoolean,
    title: new Present('Boolean 2'),
    example: new Present(false)
  })

  assertEquals(bool1 !== bool2, true)
  assertEquals(bool1.title, new Present('Boolean 1'))
  assertEquals(bool2.title, new Present('Boolean 2'))
  assertEquals(bool1.example, new Present(true))
  assertEquals(bool2.example, new Present(false))
})

Deno.test('OasBoolean - readOnly and writeOnly can both be set', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    readOnly: true,
    writeOnly: true
  })

  assertEquals(bool.readOnly, true)
  assertEquals(bool.writeOnly, true)
})

Deno.test('OasBoolean - extensionFields stores custom properties', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    extensionFields: {
      'x-internal': true,
      'x-custom-field': 'custom value',
      'x-metadata': { key: 'value' }
    }
  })

  assertEquals(bool.extensionFields, {
    'x-internal': true,
    'x-custom-field': 'custom value',
    'x-metadata': { key: 'value' }
  })
})

Deno.test('OasBoolean - extensionFields supports various value types', () => {
  const bool = new OasBoolean({
    ...fillers.OasBoolean,
    extensionFields: {
      'x-string': 'text',
      'x-number': 42,
      'x-boolean': true,
      'x-array': [1, 2, 3],
      'x-object': { nested: 'value' },
      'x-null': null
    }
  })

  assertEquals(bool.extensionFields?.['x-string'], 'text')
  assertEquals(bool.extensionFields?.['x-number'], 42)
  assertEquals(bool.extensionFields?.['x-boolean'], true)
  assertEquals(bool.extensionFields?.['x-array'], [1, 2, 3])
  assertEquals(bool.extensionFields?.['x-object'], { nested: 'value' })
  assertEquals(bool.extensionFields?.['x-null'], null)
})

Deno.test('OasBoolean - nullable=true allows null in example, default, enums', () => {
  const bool = new OasBoolean<true>({
    ...fillers.OasBoolean,
    nullable: true,
    example: new Present(null),
    default: new Present(null),
    enums: new Present([true, false, null])
  })

  assertEquals(bool.nullable, true)
  assertEquals(bool.example, new Present(null))
  assertEquals(bool.default, new Present(null))
  assertEquals(bool.enums, new Present([true, false, null]))

  const jsonSchema = toJsonSchema(bool)
  assertEquals(jsonSchema.nullable, true)
  assertEquals(jsonSchema.example, null)
  assertEquals(jsonSchema.default, null)
  assertEquals(jsonSchema.enum, [true, false, null])
})

Deno.test('OasBoolean - nullable=false does not allow null', () => {
  const bool = new OasBoolean<false>({
    ...fillers.OasBoolean,
    nullable: false,
    example: new Present(true),
    default: new Present(false),
    enums: new Present([true, false])
  })

  assertEquals(bool.nullable, false)
  assertEquals(bool.example, new Present(true))
  assertEquals(bool.default, new Present(false))
  assertEquals(bool.enums, new Present([true, false]))
})

Deno.test('OasBoolean - type narrowing works correctly with nullable parameter', () => {
  const nullableBool = new OasBoolean<true>({
    ...fillers.OasBoolean,
    nullable: true
  })
  const nonNullableBool = new OasBoolean<false>({
    ...fillers.OasBoolean,
    nullable: false
  })

  assertEquals(nullableBool.type, 'boolean')
  assertEquals(nonNullableBool.type, 'boolean')
  assertEquals(nullableBool.nullable, true)
  assertEquals(nonNullableBool.nullable, false)
})

// JSR's fast check needs an explicit type on each exported schema. The
// schemas are annotated with their hand-written types; this pins that the
// annotation is exactly that type, for what a schema reads and gives.
Deno.test('oasBooleanData has the type OasBooleanData', () => {
  assertType<IsExact<v.InferOutput<typeof oasBooleanData>, OasBooleanData>>(true)
  assertType<IsExact<v.InferInput<typeof oasBooleanData>, OasBooleanData>>(true)
})
