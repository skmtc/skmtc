import { assertEquals, assertNotEquals } from '@std/assert'
import { fromModelKey, toModelName } from '@/helpers/refFns.ts'
import { toSegmentsName, toShortHash } from '@/helpers/segmentNames.ts'

Deno.test('toSegmentsName - joins alphanumeric segments as they are', () => {
  assertEquals(toSegmentsName(['Pet', 'properties', 'tag']), 'Pet_properties_tag')
  assertEquals(toSegmentsName(['oneOf', '0']), 'oneOf_0')
  assertEquals(toSegmentsName([]), '')
})

Deno.test('toSegmentsName - a segment that is not alphanumeric gets a hash of itself', () => {
  assertEquals(toSegmentsName(['properties', '@type']), `properties_type${toShortHash('@type')}`)
  assertNotEquals(toSegmentsName(['@type']), toSegmentsName(['type']))
  assertNotEquals(toSegmentsName(['a_b']), toSegmentsName(['a', 'b']))
  assertNotEquals(toSegmentsName(['a/b']), toSegmentsName(['a~b']))
})

Deno.test('toSegmentsName - is the name that toModelName gives a pointer below a component schema', () => {
  const steps = ['Pet', 'properties', 'home/address', 'items', '~tilde', '']

  assertEquals(
    toModelName(fromModelKey('#/components/schemas/Pet/properties/home~1address/items/~0tilde/')),
    toSegmentsName(steps)
  )
})

Deno.test('toShortHash - gives one value for one text', () => {
  assertEquals(toShortHash('@type'), 'kocalj')
  assertEquals(toShortHash(''), toShortHash(''))
  assertNotEquals(toShortHash('a'), toShortHash('b'))
})
