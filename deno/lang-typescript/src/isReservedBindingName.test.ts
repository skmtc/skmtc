import { assertEquals } from '@std/assert/equals'
// The same version as the copy in `vendor/`. Change the two together.
// @deno-types="npm:@types/babel__helper-validator-identifier@7.15.2"
import { isKeyword, isStrictBindReservedWord } from 'npm:@babel/helper-validator-identifier@7.27.1'
import { isReservedBindingName } from '@/src/isReservedBindingName.ts'
import { sanitizeIdentifier } from '@/src/sanitizeIdentifier.ts'

/** Babel's answer for a binding in a module: either of its two checks. */
const babelIsReservedBindingName = (name: string): boolean =>
  isKeyword(name) || isStrictBindReservedWord(name, true)

/** Every word Babel's two checks reserve in a module. */
const reservedWords = [
  ...['break', 'case', 'catch', 'continue', 'debugger', 'default', 'do', 'else', 'finally'],
  ...['for', 'function', 'if', 'return', 'switch', 'throw', 'try', 'var', 'const', 'while'],
  ...['with', 'new', 'this', 'super', 'class', 'extends', 'export', 'import', 'null', 'true'],
  ...['false', 'in', 'instanceof', 'typeof', 'void', 'delete'],
  ...['implements', 'interface', 'let', 'package', 'private', 'protected', 'public', 'static'],
  ...['yield', 'eval', 'arguments', 'await', 'enum']
]

Deno.test('isReservedBindingName - every reserved word', async t => {
  for (const word of reservedWords) {
    await t.step(word, () => {
      assertEquals(babelIsReservedBindingName(word), true)
      assertEquals(isReservedBindingName(word), true)
      assertEquals(sanitizeIdentifier(word), `${word}Value`)
    })
  }
})

Deno.test('isReservedBindingName - names that are not reserved', async t => {
  const names = [
    ...['user', 'Export', 'EXPORT', 'exports', 'exportValue', ' export', 'export ', ''],
    // Contextual words, globals and the reserved words of older editions.
    ...['as', 'async', 'from', 'get', 'of', 'set', 'type', 'undefined', 'NaN', 'Infinity'],
    ...['abstract', 'boolean', 'byte', 'char', 'double', 'final', 'float', 'goto', 'int'],
    ...['long', 'native', 'short', 'synchronized', 'throws', 'transient', 'volatile'],
    // Properties every object has.
    ...['constructor', 'toString', '__proto__', 'hasOwnProperty']
  ]

  for (const name of names) {
    await t.step(JSON.stringify(name), () => {
      assertEquals(babelIsReservedBindingName(name), false)
      assertEquals(isReservedBindingName(name), false)
    })
  }
})
