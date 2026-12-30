import { assertEquals } from '@std/assert'
import { type CanBeNothing, isNothing, Maybe, Nothing, nothing, Present } from '@/dsl/Nothing.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import type { Stringable } from '@/dsl/Stringable.ts'
import { toGenerateContext } from '@/test/toGenerateContext.ts'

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
  const description: Maybe<string> = new Present('A user')

  // Type-level: in the other branch `description` is a `string`, with no `as`.
  const length = Nothing.is(description) ? 0 : description.inner.length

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

Deno.test('a Present renders its value, and JSON.stringify writes the value', () => {
  const description: Maybe<string> = new Present('A user')

  assertEquals(`${description}`, 'A user')
  assertEquals(JSON.stringify({ description, summary: nothing }), '{"description":"A user"}')
})

Deno.test('JSON.stringify of a Present writes a value as its own toJSON does', () => {
  const ref = { internal: 1, toJSON: () => ({ $ref: '#/components/schemas/User' }) }

  assertEquals(JSON.stringify({ schema: new Present(ref) }), JSON.stringify({ schema: ref }))
  assertEquals(JSON.stringify({ value: new Present(null) }), '{"value":null}')
})

Deno.test('Maybe.fromUndefined gives nothing for undefined only', () => {
  assertEquals(Maybe.fromUndefined(undefined), nothing)

  // `null`, `''`, `0` and `false` are values.
  for (const value of [null, '', 0, false]) {
    assertEquals(Maybe.fromUndefined(value), new Present(value))
  }
})

// A field that is a `Maybe` already is an easy input: the keywords next to a
// `$ref` are `undefined` when absent, and a schema's own are `nothing`.
Deno.test('Maybe.fromUndefined gives a Maybe as it is, so a Maybe never holds a Maybe', () => {
  const present: Maybe<string> = new Present('A user')
  const absent: Maybe<string> = nothing

  assertEquals(Maybe.fromUndefined(present) === present, true)
  assertEquals(Maybe.fromUndefined(absent) === nothing, true)
  assertEquals(Maybe.fromUndefined(absent).valueOr('fallback'), 'fallback')
})

Deno.test('map calls the function for a Present and not for a Nothing', () => {
  const present: Maybe<string> = new Present('A user\nMore text')
  const absent: Maybe<string> = nothing
  const calls: string[] = []
  const firstLine = (text: string): string => {
    calls.push(text)

    return text.split('\n')[0]
  }

  assertEquals(present.map(firstLine), new Present('A user'))
  assertEquals(absent.map(firstLine), nothing)
  assertEquals(calls, ['A user\nMore text'])
})

Deno.test('map returns a Maybe that the function gives, so a Maybe never holds a Maybe', () => {
  const min: Maybe<number> = new Present(0)
  const max: Maybe<number> = new Present(5)
  const toLimit = (limit: Maybe<number>): Maybe<string> => limit.map(value => (value > 0 ? `max ${value}` : nothing))

  // The trap: a Present that holds `nothing` would render '' and still count as present in a List.
  assertEquals(toLimit(min), nothing)
  assertEquals(toLimit(max), new Present('max 5'))
  assertEquals(max.map(value => new Present(value + 1)), new Present(6))
})

Deno.test('or gives the fallback Maybe for a Nothing only', () => {
  const summary: Maybe<string> = nothing
  const description: Maybe<string> = new Present('The description')

  assertEquals(summary.or(description), description)
  assertEquals(description.or(new Present('other')), description)
  assertEquals(summary.or(nothing), nothing)
})

Deno.test('valueOr gives the value, or the fallback for a Nothing', () => {
  const security: Maybe<string[]> = nothing

  assertEquals(security.valueOr([]), [])
  assertEquals(new Present(['apiKey']).valueOr([]), ['apiKey'])
  // `0` is a value: the fallback is for a Nothing only.
  assertEquals(new Present(0).valueOr(10), 0)
})

Deno.test('Present.is knows a Present that another copy of core made', () => {
  const otherCopyBrand: unique symbol = Symbol.for('@skmtc/core/Present')

  class OtherCopyPresent {
    readonly [otherCopyBrand] = true
    readonly inner = 'A user'
  }

  assertEquals(Present.is(new OtherCopyPresent()), true)
  assertEquals(Present.is(new Present('A user')), true)
  assertEquals(Present.is(nothing), false)
  assertEquals(Present.is('A user'), false)
})

Deno.test('a Present of a value that renders nothing is nothing to a List', () => {
  const empty: CanBeNothing = { isNothing: () => true, toString: () => '' }

  assertEquals(isNothing(new Present(empty)), true)
  assertEquals(isNothing(new Present('')), false)
})

class Flag extends SnippetBase {
  name: string

  constructor(name: string) {
    super({ context: toGenerateContext() })

    this.name = name
  }

  override toString(): string {
    return `--${this.name}`
  }
}

Deno.test('a snippet is a Maybe of its own class, with no Present around it', () => {
  const toFlag = (shown: boolean): Maybe<Flag> => (shown ? new Flag('text') : nothing)
  const flag = toFlag(true)

  assertEquals(Present.is(flag), true)
  assertEquals(Nothing.is(flag) ? '' : flag.inner.name, 'text')
  assertEquals(`${toFlag(true)}${toFlag(false)}`, '--text')
})

Deno.test('map gives the snippet that the function builds, not a Present that holds it', () => {
  const name: Maybe<string> = new Present('force')
  const flag = name.map(text => new Flag(text))

  assertEquals(flag instanceof Flag, true)
  assertEquals(flag.map(snippet => snippet.name), new Present('force'))
  assertEquals(flag.or(nothing), flag)
  assertEquals(flag.valueOr('none') instanceof Flag, true)
})
