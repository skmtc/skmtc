import { assertEquals } from '@std/assert'
import { type CanBeNothing, isNothing, type Maybe, Nothing, nothing } from '@/dsl/Nothing.ts'
import type { Stringable } from '@/dsl/Stringable.ts'

Deno.test('nothing renders an empty string in a template literal', () => {
  assertEquals(`a${nothing}b`, 'ab')
})

Deno.test('Nothing.is is true for nothing and false for the falsy JSON values', () => {
  assertEquals(Nothing.is(nothing), true)

  // `null`, `''`, `0` and `false` are values, not absence. `??` and `?.`
  // treat `null` as absent; `Nothing.is` must not.
  for (const value of [null, undefined, '', 0, false, [], {}]) {
    assertEquals(Nothing.is(value), false, `${JSON.stringify(value)}`)
  }
})

Deno.test('Nothing.is knows a Nothing that another copy of core made', () => {
  // A bundle can hold two copies of @skmtc/core. Their Nothing classes are
  // different objects, so `instanceof` fails. This class stands in for the
  // other copy: it carries the same global symbol and nothing else.
  const otherCopyBrand: unique symbol = Symbol.for('@skmtc/core/Nothing')

  class OtherCopyNothing {
    readonly [otherCopyBrand] = true
    isNothing(): true {
      return true
    }
    toString(): string {
      return ''
    }
  }

  const other = new OtherCopyNothing()

  assertEquals(other instanceof Nothing, false)
  assertEquals(Nothing.is(other), true)
})

Deno.test('Nothing.is narrows a Maybe to the present value', () => {
  const description: Maybe<string> = 'A user'

  // Type-level: in the other branch `description` is a `string`, with no `as`.
  const length = Nothing.is(description) ? 0 : description.length

  assertEquals(length, 6)
})

Deno.test('isNothing is false for strings, including the empty string', () => {
  // A string is a primitive: `'isNothing' in 'abc'` throws, so the check must
  // test for an object first.
  assertEquals(isNothing('abc'), false)
  assertEquals(isNothing(''), false)
})

Deno.test('isNothing reads isNothing() of any object that has it', () => {
  const present: CanBeNothing = { isNothing: () => false, toString: () => 'x' }
  const plain: Stringable = { toString: () => '' }

  assertEquals(isNothing(nothing), true)
  assertEquals(isNothing(present), false)
  // Renders '' but has no isNothing(): present. Presence is never read from
  // the rendered text.
  assertEquals(isNothing(plain), false)
})
