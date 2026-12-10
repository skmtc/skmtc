import { toJsonSchema } from '@/test/toJsonSchema.ts'
import { nothing } from '@/dsl/Nothing.ts'
import { assertEquals, assertStrictEquals } from '@std/assert'
import { OasUnknown } from './Unknown.ts'
import { Present } from '@/dsl/Nothing.ts'

Deno.test('OasUnknown - constructor with no arguments creates empty unknown instance', () => {
  const unknown = new OasUnknown(OasUnknown.filler)

  assertEquals(unknown.type, 'unknown')
  assertEquals(unknown.oasType, 'schema')
  assertEquals(unknown.title, nothing)
  assertEquals(unknown.description, nothing)
  assertEquals(unknown.extensionFields, {})
  assertEquals(unknown.example, nothing)
  assertEquals(unknown.nullable, undefined)
})

Deno.test('OasUnknown - constructor with title field sets title correctly', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    title: new Present('Unknown Type')
  })

  assertEquals(unknown.title, new Present('Unknown Type'))
  assertEquals(unknown.description, nothing)
  assertEquals(unknown.extensionFields, {})
  assertEquals(unknown.example, nothing)
  assertEquals(unknown.nullable, undefined)
})

Deno.test('OasUnknown - constructor with description field sets description correctly', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    description: new Present('A type that is not specified')
  })

  assertEquals(unknown.title, nothing)
  assertEquals(unknown.description, new Present('A type that is not specified'))
  assertEquals(unknown.extensionFields, {})
  assertEquals(unknown.example, nothing)
  assertEquals(unknown.nullable, undefined)
})

Deno.test('OasUnknown - constructor with all fields', () => {
  const unknown = new OasUnknown({
    title: new Present('Unknown Type'),
    description: new Present('A flexible type'),
    extensionFields: { 'x-custom': 'value' },
    example: new Present({ data: 'example' }),
    nullable: true
  })

  assertEquals(unknown.title, new Present('Unknown Type'))
  assertEquals(unknown.description, new Present('A flexible type'))
  assertEquals(unknown.extensionFields, { 'x-custom': 'value' })
  assertEquals(unknown.example, new Present({ data: 'example' }))
  assertEquals(unknown.nullable, true)
})

Deno.test('OasUnknown - constructor with extensionFields only', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    extensionFields: {
      'x-internal': true,
      'x-version': '1.0'
    }
  })

  assertEquals(unknown.extensionFields, {
    'x-internal': true,
    'x-version': '1.0'
  })
  assertEquals(unknown.title, nothing)
  assertEquals(unknown.description, nothing)
})

Deno.test('OasUnknown - constructor with example field', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    example: new Present('example value')
  })

  assertEquals(unknown.example, new Present('example value'))
})

Deno.test('OasUnknown - constructor with nullable field', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    nullable: true
  })

  assertEquals(unknown.nullable, true)
})

Deno.test('OasUnknown - oasType property is always "schema"', () => {
  const unknown1 = new OasUnknown(OasUnknown.filler)
  const unknown2 = new OasUnknown({ ...OasUnknown.filler, title: new Present('Test') })
  const unknown3 = new OasUnknown({ ...OasUnknown.filler, extensionFields: {} })

  assertEquals(unknown1.oasType, 'schema')
  assertEquals(unknown2.oasType, 'schema')
  assertEquals(unknown3.oasType, 'schema')
})

Deno.test('OasUnknown - type property is always "unknown"', () => {
  const unknown1 = new OasUnknown(OasUnknown.filler)
  const unknown2 = new OasUnknown({ ...OasUnknown.filler, description: new Present('Test description') })
  const unknown3 = new OasUnknown({ ...OasUnknown.filler, nullable: true })

  assertEquals(unknown1.type, 'unknown')
  assertEquals(unknown2.type, 'unknown')
  assertEquals(unknown3.type, 'unknown')
})

Deno.test('OasUnknown - isRef() always returns false', () => {
  const unknown1 = new OasUnknown(OasUnknown.filler)
  const unknown2 = new OasUnknown({ ...OasUnknown.filler, title: new Present('Test') })
  const unknown3 = new OasUnknown({ ...OasUnknown.filler, extensionFields: {} })

  assertEquals(unknown1.isRef(), false)
  assertEquals(unknown2.isRef(), false)
  assertEquals(unknown3.isRef(), false)
})

Deno.test('OasUnknown - resolve() returns itself', () => {
  const unknown = new OasUnknown({ ...OasUnknown.filler, title: new Present('Test') })
  const resolved = unknown.resolve()

  assertStrictEquals(resolved, unknown)
  assertEquals(resolved.title, new Present('Test'))
})

Deno.test('OasUnknown - resolveOnce() returns itself', () => {
  const unknown = new OasUnknown({ ...OasUnknown.filler, description: new Present('Test description') })
  const resolved = unknown.resolveOnce()

  assertStrictEquals(resolved, unknown)
  assertEquals(resolved.description, new Present('Test description'))
})

Deno.test('OasUnknown - toJsonSchema() with all fields returns only title, description, example, examples, const', () => {
  const unknown = new OasUnknown({
    title: new Present('Unknown Type'),
    description: new Present('A flexible type'),
    extensionFields: { 'x-custom': 'value' },
    example: new Present({ data: 'example' }),
    nullable: true
  })

  const jsonSchema = toJsonSchema(unknown)

  // Only title, description, and example are included in JSON schema
  assertEquals(jsonSchema, {
    title: 'Unknown Type',
    description: 'A flexible type',
    example: { data: 'example' },
    examples: undefined,
    const: undefined
  })

  // Verify that nullable and extensionFields are NOT included
  assertEquals((jsonSchema as any).nullable, undefined)
  assertEquals((jsonSchema as any).extensionFields, undefined)
})

Deno.test('OasUnknown - toJsonSchema() with minimal fields', () => {
  const unknown = new OasUnknown(OasUnknown.filler)

  const jsonSchema = toJsonSchema(unknown)

  assertEquals(jsonSchema, {
    title: undefined,
    description: undefined,
    example: undefined,
    examples: undefined,
    const: undefined
  })
})

Deno.test('OasUnknown - toJsonSchema() with only example', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    example: new Present('example value')
  })

  const jsonSchema = toJsonSchema(unknown)

  assertEquals(jsonSchema, {
    title: undefined,
    description: undefined,
    example: 'example value',
    examples: undefined,
    const: undefined
  })
})

Deno.test('OasUnknown - toJsonSchema() ignores options parameter', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    title: new Present('Test'),
    description: new Present('Description')
  })

  // Options parameter should be ignored
  const jsonSchema1 = toJsonSchema(unknown)
  const jsonSchema2 = toJsonSchema(unknown, {} as any)

  assertEquals(jsonSchema1, jsonSchema2)
  assertEquals(jsonSchema1, {
    title: 'Test',
    description: 'Description',
    example: undefined,
    examples: undefined,
    const: undefined
  })
})

Deno.test('OasUnknown - toJsonSchema() does NOT include nullable or extensionFields', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    title: new Present('Test'),
    nullable: true,
    extensionFields: { 'x-custom': 'should not appear' }
  })

  const jsonSchema = toJsonSchema(unknown)

  // Explicitly verify these fields are not present
  assertEquals(jsonSchema.hasOwnProperty('nullable'), false)
  assertEquals(jsonSchema.hasOwnProperty('extensionFields'), false)
  assertEquals(Object.keys(jsonSchema).length, 5) // Only title, description, example, examples, const
})

Deno.test('OasUnknown - example can be a string', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    example: new Present('string example')
  })

  assertEquals(unknown.example, new Present('string example'))
  assertEquals(toJsonSchema(unknown).example, 'string example')
})

Deno.test('OasUnknown - example can be a number', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    example: new Present(42)
  })

  assertEquals(unknown.example, new Present(42))
  assertEquals(toJsonSchema(unknown).example, 42)
})

Deno.test('OasUnknown - example can be an object', () => {
  const exampleObj = { name: 'test', value: 123 }
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    example: new Present(exampleObj)
  })

  assertEquals(unknown.example, new Present(exampleObj))
  assertEquals(toJsonSchema(unknown).example, exampleObj)
})

Deno.test('OasUnknown - example can be an array', () => {
  const exampleArray = [1, 2, 3, 'four']
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    example: new Present(exampleArray)
  })

  assertEquals(unknown.example, new Present(exampleArray))
  assertEquals(toJsonSchema(unknown).example, exampleArray)
})

Deno.test('OasUnknown - example can be null', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    example: new Present(null)
  })

  assertEquals(unknown.example, new Present(null))
  assertEquals(toJsonSchema(unknown).example, null)
})

Deno.test('OasUnknown - an example that is left out is nothing', () => {
  const unknown = new OasUnknown(OasUnknown.filler)

  assertEquals(unknown.example, nothing)
  assertEquals(toJsonSchema(unknown).example, undefined)
})

Deno.test('OasUnknown - extensionFields can store custom properties', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    extensionFields: {
      'x-internal': true,
      'x-version': '2.0',
      'x-metadata': { key: 'value' }
    }
  })

  assertEquals(unknown.extensionFields, {
    'x-internal': true,
    'x-version': '2.0',
    'x-metadata': { key: 'value' }
  })
})

Deno.test('OasUnknown - extensionFields support various value types', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    extensionFields: {
      'x-string': 'text',
      'x-number': 42,
      'x-boolean': true,
      'x-array': [1, 2, 3],
      'x-object': { nested: 'value' },
      'x-null': null
    }
  })

  assertEquals(unknown.extensionFields?.['x-string'], 'text')
  assertEquals(unknown.extensionFields?.['x-number'], 42)
  assertEquals(unknown.extensionFields?.['x-boolean'], true)
  assertEquals(unknown.extensionFields?.['x-array'], [1, 2, 3])
  assertEquals(unknown.extensionFields?.['x-object'], { nested: 'value' })
  assertEquals(unknown.extensionFields?.['x-null'], null)
})

Deno.test('OasUnknown - extensionFields can be empty object', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    extensionFields: {}
  })

  assertEquals(unknown.extensionFields, {})
})

Deno.test('OasUnknown - constructor with empty object behaves same as no arguments', () => {
  const unknown1 = new OasUnknown(OasUnknown.filler)
  const unknown2 = new OasUnknown(OasUnknown.filler)

  assertEquals(unknown1.type, unknown2.type)
  assertEquals(unknown1.oasType, unknown2.oasType)
  assertEquals(unknown1.title, unknown2.title)
  assertEquals(unknown1.description, unknown2.description)
  assertEquals(unknown1.extensionFields, unknown2.extensionFields)
  assertEquals(unknown1.example, unknown2.example)
  assertEquals(unknown1.nullable, unknown2.nullable)
})

Deno.test('OasUnknown - multiple instances are independent', () => {
  const unknown1 = new OasUnknown({ ...OasUnknown.filler, title: new Present('Unknown 1'), example: new Present('example1') })
  const unknown2 = new OasUnknown({ ...OasUnknown.filler, title: new Present('Unknown 2'), example: new Present('example2') })

  assertEquals(unknown1 !== unknown2, true)
  assertEquals(unknown1.title, new Present('Unknown 1'))
  assertEquals(unknown2.title, new Present('Unknown 2'))
  assertEquals(unknown1.example, new Present('example1'))
  assertEquals(unknown2.example, new Present('example2'))
})

Deno.test('OasUnknown - the optional fields can be undefined, and the Maybe inputs can be nothing', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    extensionFields: undefined,
    nullable: undefined
  })

  assertEquals(unknown.title, nothing)
  assertEquals(unknown.description, nothing)
  assertEquals(unknown.extensionFields, {})
  assertEquals(unknown.example, nothing)
  assertEquals(unknown.nullable, undefined)
})

Deno.test('OasUnknown - nullable flag can be true, false, or undefined', () => {
  const unknownTrue = new OasUnknown({ ...OasUnknown.filler, nullable: true })
  const unknownFalse = new OasUnknown({ ...OasUnknown.filler, nullable: false })
  const unknownUndefined = new OasUnknown({ ...OasUnknown.filler, nullable: undefined })

  assertEquals(unknownTrue.nullable, true)
  assertEquals(unknownFalse.nullable, false)
  assertEquals(unknownUndefined.nullable, undefined)
})

Deno.test('OasUnknown - typical usage for unspecified schema type', () => {
  const unknown = new OasUnknown({
    title: new Present('Flexible Data'),
    description: new Present('This field can accept any type of data'),
    example: new Present({ any: 'data', can: 'go', here: true })
  })

  assertEquals(unknown.type, 'unknown')
  assertEquals(unknown.title, new Present('Flexible Data'))

  const jsonSchema = toJsonSchema(unknown)
  assertEquals(jsonSchema.title, 'Flexible Data')
  assertEquals(jsonSchema.description, 'This field can accept any type of data')
})

Deno.test('OasUnknown - usage with extension fields for custom metadata', () => {
  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    title: new Present('Custom Type'),
    extensionFields: {
      'x-internal-id': '12345',
      'x-deprecated': true,
      'x-migration-path': 'Use NewType instead'
    }
  })

  assertEquals(unknown.extensionFields?.['x-internal-id'], '12345')
  assertEquals(unknown.extensionFields?.['x-deprecated'], true)

  // Extension fields should not appear in JSON schema
  const jsonSchema = toJsonSchema(unknown)
  assertEquals((jsonSchema as any)['x-internal-id'], undefined)
})

Deno.test('OasUnknown - example field preserves complex nested structures', () => {
  const complexExample = {
    user: {
      id: 123,
      profile: {
        name: 'John',
        tags: ['admin', 'verified']
      }
    },
    metadata: null
  }

  const unknown = new OasUnknown({
    ...OasUnknown.filler,
    example: new Present(complexExample)
  })

  assertEquals(unknown.example, new Present(complexExample))
  assertEquals(toJsonSchema(unknown).example, complexExample)
})
