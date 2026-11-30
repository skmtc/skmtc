import { assertEquals } from '@std/assert/equals'
import { assertThrows } from '@std/assert/throws'
import { sanitize } from './sanitize.ts'

const cases: [input: string, name: string, code: string][] = [
  ['id', 'id', 'id'],
  ['class', 'class', '`class`'],
  // Most soft keywords are valid names.
  ['data', 'data', 'data'],
  // With no backticks, some code that uses these names does not compile.
  ['by', 'by', '`by`'],
  ['constructor', 'constructor', '`constructor`'],
  ['context', 'context', '`context`'],
  ['dynamic', 'dynamic', '`dynamic`'],
  ['init', 'init', '`init`'],
  ['suspend', 'suspend', '`suspend`'],
  ['1st', '1st', '`1st`'],
  ['user-id', 'user-id', '`user-id`'],
  ['a.b', 'ab', 'ab'],
  // It becomes a keyword only after it loses a character.
  ['cl.ass', 'class', '`class`'],
  ['café', 'café', '`café`'],
  ['日本-id', '日本-id', '`日本-id`'],
  ['-', '-', '`-`'],
  // Kotlin reserves the names that have only underscores.
  ['__', '__', '`__`'],
  // With this character, the compiler cannot write the file of a class.
  ['a\0b', 'ab', 'ab'],
  ['a\nb', 'ab', 'ab'],
  ['', '_', '`_`'],
  ['.', '_', '`_`']
]

Deno.test('sanitize gives the name without backticks, and the code with them', () => {
  for (const [input, name, code] of cases) {
    const sanitized = sanitize(input, { type: 'identifier' })

    assertEquals(sanitized.name, name)
    assertEquals(`${sanitized}`, code)
  }
})

Deno.test('sanitize with onFail throw throws only when backticks cannot keep the name', () => {
  for (const [input, name] of cases) {
    if (input === name) {
      assertEquals(sanitize(input, { type: 'identifier', onFail: 'throw' }).name, name)
    } else {
      assertThrows(
        () => sanitize(input, { type: 'identifier', onFail: 'throw' }),
        Error,
        `'${input}' is not a valid Kotlin name`
      )
    }
  }
})
