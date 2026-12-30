import { assertEquals, assertStrictEquals, assertThrows } from '@std/assert'
import { toValueDescription } from '@/dsl/Documented.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'

class Model {
  description: unknown

  constructor(description: unknown) {
    this.description = description
  }

  toString(): string {
    return '{}'
  }
}

/** A value from a generator that ran without a type check. */
// deno-lint-ignore no-explicit-any
const toUnchecked = (description: unknown): GeneratedValue => new Model(description) as any

Deno.test('toValueDescription gives the Maybe that the value carries', () => {
  const description = new Present('A cake.')

  assertStrictEquals(toValueDescription({ description }), description)
  assertStrictEquals(toValueDescription({ description: nothing }), nothing)
})

Deno.test('toValueDescription gives nothing for a value with no description', () => {
  const text: GeneratedValue = 'string'

  assertStrictEquals(toValueDescription({}), nothing)
  assertStrictEquals(toValueDescription(text), nothing)
})

Deno.test('toValueDescription throws for a description that is not a Maybe, and names the class', () => {
  const message =
    "The 'description' of 'Model' is not a Maybe. Use 'new Present(...)' for a text, or 'nothing' for none (from '@skmtc/core/Nothing')."

  for (const description of ['A cake.', '', null]) {
    assertEquals(assertThrows(() => toValueDescription(toUnchecked(description)), Error).message, message)
  }
})

Deno.test('a value with a plain string for its description does not compile', () => {
  // @ts-expect-error a plain string is not a Maybe
  const value: GeneratedValue = { description: 'A cake.', toString: () => '{}' }

  assertThrows(() => toValueDescription(value), Error, 'new Present(...)')
})
