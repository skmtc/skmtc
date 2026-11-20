import { assertEquals } from '@std/assert'
import { omitEmpty } from '@/helpers/omitEmpty.ts'

Deno.test('omitEmpty gives undefined for an empty object or array', () => {
  assertEquals(omitEmpty({}), undefined)
  assertEquals(omitEmpty([]), undefined)
})

Deno.test('omitEmpty gives a collection with items back unchanged', () => {
  const properties = { id: 'string' }
  const required = ['id']

  assertEquals(omitEmpty(properties), properties)
  assertEquals(omitEmpty(required), required)
})
