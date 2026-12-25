import { assertEquals, assertStrictEquals } from '@std/assert'
import { setOwn, toOwnChild } from '@/helpers/ownKeys.ts'
import { withProtoAccessor } from '@/test/withProtoAccessor.ts'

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

Deno.test('setOwn - writes __proto__ as an own key where the runtime has the accessor', () => {
  const { result: record, added } = withProtoAccessor(() => {
    const record: Record<string, Record<string, number>> = {}
    setOwn(record, '__proto__', { a: 1 })
    setOwn(record, '__proto__', { a: 2 })

    return record
  })

  assertEquals(Object.keys(record), ['__proto__'])
  assertEquals(Object.getOwnPropertyDescriptor(record, '__proto__')?.value, { a: 2 })
  assertStrictEquals(Object.getPrototypeOf(record), Object.prototype)
  assertEquals(added, [])
})

Deno.test('toOwnChild - adds an own __proto__ child where the runtime has the accessor', () => {
  const { result, added } = withProtoAccessor(() => {
    const record: Record<string, Record<string, number>> = {}
    toOwnChild(record, '__proto__').get = 1

    return { record, again: toOwnChild(record, '__proto__') }
  })

  assertEquals(Object.keys(result.record), ['__proto__'])
  assertEquals(Object.getOwnPropertyDescriptor(result.record, '__proto__')?.value, { get: 1 })
  assertStrictEquals(
    result.again,
    Object.getOwnPropertyDescriptor(result.record, '__proto__')?.value
  )
  assertStrictEquals(Object.getPrototypeOf(result.record), Object.prototype)
  assertEquals(added, [])
})
