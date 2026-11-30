import { assertEquals } from '@std/assert/equals'
import { assertThrows } from '@std/assert/throws'
import { sanitize, type TsNameType } from '@/src/sanitize.ts'

const cases: [name: string, property: string, variable: string, type: string][] = [
  ['id', 'id', 'id', 'id'],
  ['class', 'class', 'classValue', 'classValue'],
  // A type cannot have the name of a built-in type. A variable can.
  ['string', 'string', 'string', 'stringValue'],
  ['as', 'as', 'as', 'asValue'],
  // `type readonly = …` is valid, but `{ x: readonly }` does not parse.
  ['readonly', 'readonly', 'readonly', 'readonlyValue'],
  ['keyof', 'keyof', 'keyof', 'keyofValue'],
  ['infer', 'infer', 'infer', 'inferValue'],
  ['unique', 'unique', 'unique', 'uniqueValue'],
  ['intrinsic', 'intrinsic', 'intrinsic', 'intrinsicValue'],
  // With no brackets, this key sets the prototype of an object literal.
  ['__proto__', "['__proto__']", '__proto__', '__proto__'],
  // It becomes a built-in name only after it loses a character.
  ['str-ing', "'str-ing'", 'string', 'stringValue'],
  ['1st', "'1st'", '_1st', '_1st'],
  ['user-id', "'user-id'", 'userid', 'userid'],
  ['a.b', "'a.b'", 'ab', 'ab'],
  ["it's", "'it\\'s'", 'its', 'its'],
  ['日本-id', "'日本-id'", '日本id', '日本id'],
  ['café', 'café', 'café', 'café'],
  // A lookup in a plain object finds this name.
  ['constructor', 'constructor', 'constructor', 'constructor'],
  ['-', "'-'", '_', '_'],
  ['', "''", '_', '_']
]

Deno.test('sanitize gives each name type its own code', () => {
  for (const [name, property, variable, type] of cases) {
    assertEquals(`${sanitize(name, { type: 'property' })}`, property)
    assertEquals(`${sanitize(name, { type: 'variable' })}`, variable)
    assertEquals(`${sanitize(name, { type: 'type' })}`, type)
  }
})

Deno.test('sanitize gives a property that keeps its value in an object literal', () => {
  for (const [name] of cases) {
    const key = sanitize(name, { type: 'property' })
    const entries: unknown = new Function(`return Object.entries({ ${key}: 1 })`)()

    assertEquals(entries, [[name, 1]])
  }
})

Deno.test('sanitize gives the name of a quoted property without its quotes', () => {
  for (const [name] of cases) {
    assertEquals(sanitize(name, { type: 'property', onFail: 'throw' }).name, name)
  }
})

Deno.test('sanitize with onFail throw throws when clean would change the name', () => {
  const types: TsNameType[] = ['variable', 'type']

  for (const [name] of cases) {
    for (const type of types) {
      if (sanitize(name, { type }).name === name) {
        assertEquals(sanitize(name, { type, onFail: 'throw' }).name, name)
      } else {
        assertThrows(
          () => sanitize(name, { type, onFail: 'throw' }),
          Error,
          `'${name}' is not a valid TypeScript ${type} name`
        )
      }
    }
  }
})
