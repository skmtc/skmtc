import { assertEquals, assertStrictEquals } from '@std/assert'
import { setOwn, toOwnChild } from '@/helpers/ownKeys.ts'

Deno.test('setOwn - writes a key as an own property', () => {
  const record: Record<string, number> = {}
  setOwn(record, 'a', 1)
  setOwn(record, '__proto__', 2)

  assertEquals(JSON.stringify(record), '{"a":1,"__proto__":2}')
  assertStrictEquals(Object.getPrototypeOf(record), Object.prototype)
})

Deno.test(
  'toOwnChild - returns the own child, and adds one in place of an inherited property',
  () => {
    const record: Record<string, Record<string, number>> = {}
    const created = toOwnChild(record, 'constructor')
    created.a = 1

    assertStrictEquals(toOwnChild(record, 'constructor'), created)
    assertEquals(JSON.stringify(record), '{"constructor":{"a":1}}')
  }
)
