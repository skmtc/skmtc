/**
 * `OasComponents.removeEntry` for a schema: the record is copied at the
 * next read, one time for each run of removals.
 */

import { assert, assertEquals, assertStrictEquals } from '@std/assert'
import { OasComponents } from '@/oas/components/Components.ts'
import { OasString } from '@/oas/string/String.ts'
import { fillers } from '@/testing/mod.ts'

const toComponents = () => {
  const schemas = Object.fromEntries(['first', 'second', 'third'].map(name => [name, new OasString(fillers.OasString)]))
  const components = new OasComponents({ schemas })
  const [first, second, third] = components.toSchemasRefNames()
  assert(first !== undefined && second !== undefined && third !== undefined)

  return { components, schemas, first, second, third }
}

Deno.test('OasComponents - removeEntry gives a schema one time, and each read of the schemas leaves it out', () => {
  const { components, schemas, second } = toComponents()

  assertStrictEquals(components.removeEntry('schemas', second), schemas.second)
  assertEquals(components.removeEntry('schemas', second), undefined)
  assertEquals(components.toSchemasRefNames(), ['first', 'third'])
  assertEquals(Object.keys(components.schemas), ['first', 'third'])
})

Deno.test('OasComponents - schemas removed one after another are all left out, and a record read before keeps them', () => {
  const { components, first, third } = toComponents()
  const before = components.schemas

  components.removeEntry('schemas', first)
  components.removeEntry('schemas', third)

  assertEquals(Object.keys(components.schemas), ['second'])
  assertEquals(Object.keys(before), ['first', 'second', 'third'])
  // No removal since the last read: the record is the same one.
  assertStrictEquals(components.schemas, components.schemas)
})

Deno.test('OasComponents - removeSchema and addSchemas read the schemas without the removed ones', () => {
  const { components, schemas, first, second, third } = toComponents()

  components.removeEntry('schemas', first)
  assertStrictEquals(components.removeSchema(second), schemas.second)
  assertEquals(components.toSchemasRefNames(), ['third'])

  components.removeEntry('schemas', third)
  components.addSchemas({ third: schemas.third, fourth: new OasString(fillers.OasString) })

  // `third` is in the schemas again: it was added after its removal.
  assertEquals(components.toSchemasRefNames(), ['third', 'fourth'])
})
