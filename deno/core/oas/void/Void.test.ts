import { nothing } from '@/dsl/Nothing.ts'
import { assertEquals, assertStrictEquals } from '@std/assert'
import { OasVoid } from './Void.ts'
import { Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('OasVoid - constructor with no arguments creates empty void instance', () => {
  const voidSchema = new OasVoid(fillers.OasVoid)

  assertEquals(voidSchema.type, 'void')
  assertEquals(voidSchema.oasType, 'schema')
  assertEquals(voidSchema.title, nothing)
  assertEquals(voidSchema.description, nothing)
})

Deno.test('OasVoid - constructor with title field sets title correctly', () => {
  const voidSchema = new OasVoid({
    ...fillers.OasVoid,
    title: new Present('No Content')
  })

  assertEquals(voidSchema.title, new Present('No Content'))
  assertEquals(voidSchema.description, nothing)
})

Deno.test('OasVoid - constructor with description field sets description correctly', () => {
  const voidSchema = new OasVoid({
    ...fillers.OasVoid,
    description: new Present('Operation completed successfully with no response body')
  })

  assertEquals(voidSchema.title, nothing)
  assertEquals(voidSchema.description, new Present('Operation completed successfully with no response body'))
})

Deno.test('OasVoid - constructor with both title and description sets both fields', () => {
  const voidSchema = new OasVoid({
    title: new Present('Deletion Successful'),
    description: new Present('Resource was successfully deleted')
  })

  assertEquals(voidSchema.title, new Present('Deletion Successful'))
  assertEquals(voidSchema.description, new Present('Resource was successfully deleted'))
})

Deno.test('OasVoid - empty() static method creates OasVoid instance', () => {
  const voidSchema = OasVoid.empty()

  assertEquals(voidSchema instanceof OasVoid, true)
  assertEquals(voidSchema.type, 'void')
  assertEquals(voidSchema.oasType, 'schema')
})

Deno.test('OasVoid - empty() returns instance with undefined title and description', () => {
  const voidSchema = OasVoid.empty()

  assertEquals(voidSchema.title, nothing)
  assertEquals(voidSchema.description, nothing)
})

Deno.test('OasVoid - oasType property is always "schema"', () => {
  const voidSchema1 = new OasVoid(fillers.OasVoid)
  const voidSchema2 = new OasVoid({ ...fillers.OasVoid, title: new Present('Test') })
  const voidSchema3 = OasVoid.empty()

  assertEquals(voidSchema1.oasType, 'schema')
  assertEquals(voidSchema2.oasType, 'schema')
  assertEquals(voidSchema3.oasType, 'schema')
})

Deno.test('OasVoid - type property is always "void"', () => {
  const voidSchema1 = new OasVoid(fillers.OasVoid)
  const voidSchema2 = new OasVoid({ ...fillers.OasVoid, description: new Present('Test description') })
  const voidSchema3 = OasVoid.empty()

  assertEquals(voidSchema1.type, 'void')
  assertEquals(voidSchema2.type, 'void')
  assertEquals(voidSchema3.type, 'void')
})

Deno.test('OasVoid - isRef() always returns false', () => {
  const voidSchema1 = new OasVoid(fillers.OasVoid)
  const voidSchema2 = new OasVoid({ ...fillers.OasVoid, title: new Present('No Content') })
  const voidSchema3 = OasVoid.empty()

  assertEquals(voidSchema1.isRef(), false)
  assertEquals(voidSchema2.isRef(), false)
  assertEquals(voidSchema3.isRef(), false)
})

Deno.test('OasVoid - resolve() returns itself', () => {
  const voidSchema = new OasVoid({ ...fillers.OasVoid, title: new Present('Test') })
  const resolved = voidSchema.resolve()

  // Should return the same instance
  assertStrictEquals(resolved, voidSchema)
  assertEquals(resolved.title, new Present('Test'))
})

Deno.test('OasVoid - resolveOnce() returns itself', () => {
  const voidSchema = new OasVoid({ ...fillers.OasVoid, description: new Present('Test description') })
  const resolved = voidSchema.resolveOnce()

  // Should return the same instance
  assertStrictEquals(resolved, voidSchema)
  assertEquals(resolved.description, new Present('Test description'))
})

Deno.test('OasVoid - constructor with empty object behaves same as no arguments', () => {
  const voidSchema1 = new OasVoid(fillers.OasVoid)
  const voidSchema2 = new OasVoid(fillers.OasVoid)

  assertEquals(voidSchema1.type, voidSchema2.type)
  assertEquals(voidSchema1.oasType, voidSchema2.oasType)
  assertEquals(voidSchema1.title, voidSchema2.title)
  assertEquals(voidSchema1.description, voidSchema2.description)
})

Deno.test('OasVoid - stores the title and description it gets, and reads one left out as nothing', () => {
  // The parsers turn an empty text into `nothing` (toProse). The class converts nothing.
  const voidSchema = new OasVoid({ ...fillers.OasVoid, title: new Present('') })

  assertEquals(voidSchema.title, new Present(''))
  assertEquals(voidSchema.description, nothing)
})

Deno.test('OasVoid - multiple instances are independent', () => {
  const voidSchema1 = new OasVoid({ ...fillers.OasVoid, title: new Present('Schema 1') })
  const voidSchema2 = new OasVoid({ ...fillers.OasVoid, title: new Present('Schema 2') })

  // Instances should be different
  assertEquals(voidSchema1 !== voidSchema2, true)

  // Changing one shouldn't affect the other
  assertEquals(voidSchema1.title, new Present('Schema 1'))
  assertEquals(voidSchema2.title, new Present('Schema 2'))

  // Even if we modify one (if it were mutable), they should remain independent
  assertEquals(voidSchema1.type, 'void')
  assertEquals(voidSchema2.type, 'void')
})

Deno.test('OasVoid - typical usage for HTTP 204 No Content response', () => {
  const noContentResponse = new OasVoid({
    title: new Present('No Content'),
    description: new Present('Operation completed successfully with no response body')
  })

  assertEquals(noContentResponse.type, 'void')
  assertEquals(noContentResponse.title, new Present('No Content'))
  assertEquals(
    noContentResponse.description,
    new Present('Operation completed successfully with no response body')
  )
  assertEquals(noContentResponse.isRef(), false)
})

Deno.test('OasVoid - typical usage as schema fallback', () => {
  // Simulating a function that returns void when schema is missing
  function processOptionalSchema(schema: unknown): OasVoid {
    if (!schema) {
      return OasVoid.empty()
    }
    return OasVoid.empty() // simplified for test
  }

  const fallbackSchema = processOptionalSchema(undefined)

  assertEquals(fallbackSchema instanceof OasVoid, true)
  assertEquals(fallbackSchema.type, 'void')
  assertEquals(fallbackSchema.title, nothing)
  assertEquals(fallbackSchema.description, nothing)
})

Deno.test('OasVoid - factory method is equivalent to constructor with empty object', () => {
  const voidFromEmpty = OasVoid.empty()
  const voidFromConstructor = new OasVoid(fillers.OasVoid)

  // Both should have the same properties
  assertEquals(voidFromEmpty.type, voidFromConstructor.type)
  assertEquals(voidFromEmpty.oasType, voidFromConstructor.oasType)
  assertEquals(voidFromEmpty.title, voidFromConstructor.title)
  assertEquals(voidFromEmpty.description, voidFromConstructor.description)
  assertEquals(voidFromEmpty.isRef(), voidFromConstructor.isRef())
})
