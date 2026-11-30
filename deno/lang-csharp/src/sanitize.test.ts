import { assertEquals } from '@std/assert/equals'
import { assertThrows } from '@std/assert/throws'
import { sanitize, type CsNameType } from './sanitize.ts'

const cases: [input: string, name: string, identifier: string, type: string][] = [
  ['id', 'id', 'id', 'id'],
  ['class', 'class', '@class', '@class'],
  // Only a type needs `@` for these names.
  ['file', 'file', 'file', '@file'],
  ['required', 'required', 'required', '@required'],
  ['scoped', 'scoped', 'scoped', '@scoped'],
  // `class record` compiles, but `public record? X` and `x is not` do not.
  ['record', 'record', 'record', '@record'],
  ['not', 'not', 'not', '@not'],
  ['__arglist', '__arglist', '@__arglist', '@__arglist'],
  ['__makeref', '__makeref', '@__makeref', '@__makeref'],
  ['__reftype', '__reftype', '@__reftype', '@__reftype'],
  ['__refvalue', '__refvalue', '@__refvalue', '@__refvalue'],
  ['1st', '_1st', '_1st', '_1st'],
  ['user-id', 'userid', 'userid', 'userid'],
  ['a.b', 'ab', 'ab', 'ab'],
  // It becomes a keyword only after it loses a character.
  ['cl.ass', 'class', '@class', '@class'],
  ['café', 'café', 'café', 'café'],
  ['日本-id', '日本id', '日本id', '日本id'],
  // This letter is above U+FFFF, and C# does not permit it.
  ['a𝒳', 'a', 'a', 'a'],
  ['constructor', 'constructor', 'constructor', 'constructor'],
  ['-', '_', '_', '_'],
  ['', '_', '_', '_']
]

const types: CsNameType[] = ['identifier', 'type']

Deno.test('sanitize gives the name without @, and the code with it', () => {
  for (const [input, name, identifier, type] of cases) {
    assertEquals(sanitize(input, { type: 'identifier' }).name, name)
    assertEquals(sanitize(input, { type: 'type' }).name, name)
    assertEquals(`${sanitize(input, { type: 'identifier' })}`, identifier)
    assertEquals(`${sanitize(input, { type: 'type' })}`, type)
  }
})

Deno.test('sanitize with onFail throw throws only when @ cannot keep the name', () => {
  for (const [input, name] of cases) {
    for (const type of types) {
      if (input === name) {
        assertEquals(sanitize(input, { type, onFail: 'throw' }).name, name)
      } else {
        assertThrows(
          () => sanitize(input, { type, onFail: 'throw' }),
          Error,
          `'${input}' is not a valid C# ${type} name`
        )
      }
    }
  }
})
