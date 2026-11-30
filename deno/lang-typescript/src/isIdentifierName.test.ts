import { assertEquals } from '@std/assert/equals'
// The same version as the copy in `vendor/`. Change the two together.
// @deno-types="npm:@types/babel__helper-validator-identifier@7.15.2"
import { isIdentifierName as babelIsIdentifierName } from 'npm:@babel/helper-validator-identifier@7.27.1'
import { isIdentifierName } from '@/src/isIdentifierName.ts'

type Case = [name: string, expected: boolean]

/** Each case also holds for Babel's `isIdentifierName`. */
const testCases = (kind: string, cases: Case[]): void => {
  Deno.test(`isIdentifierName - ${kind}`, async t => {
    for (const [name, expected] of cases) {
      await t.step(JSON.stringify(name), () => {
        assertEquals(isIdentifierName(name), expected)
        assertEquals(babelIsIdentifierName(name), expected)
      })
    }
  })
}

testCases('ASCII names', [
  ['a', true],
  ['Z', true],
  ['userName', true],
  ['user2', true],
  ['user name', false],
  ['user-name', false],
  ['user.name', false],
  ['a+b', false],
  [' a', false],
  ['a ', false],
  ['a\n', false],
  ['\na', false],
  ['[', false],
  ['^', false],
  ['`', false],
  ['{', false],
  ['@', false],
  ['\\u0061', false]
])

testCases('$ and _', [
  ['$', true],
  ['_', true],
  ['$value', true],
  ['_value', true],
  ['value$', true],
  ['user_id', true],
  ['__proto__', true]
])

testCases('a leading digit', [
  ['2fa', false],
  ['0', false],
  ['9_', false],
  ['_2', true],
  // Arabic-Indic digit one: ID_Continue, not ID_Start.
  ['\u{661}', false],
  ['a\u{661}', true]
])

testCases('reserved words are identifier names', [
  ['export', true],
  ['class', true],
  ['await', true],
  ['null', true]
])

testCases('Unicode letters', [
  ['é', true],
  ['café', true],
  ['日本', true],
  // A letter above the Basic Multilingual Plane, two code units.
  ['\u{20BB7}', true],
  ['a\u{20BB7}', true],
  // A combining mark continues a name and cannot start one.
  ['e\u{301}', true],
  ['\u{301}', false],
  ['€', false],
  ['a😀', false],
  // Half of a surrogate pair.
  ['\uD842', false],
  ['a\uDFB7', false]
])

testCases('zero-width joiners', [
  // U+200D, the zero-width joiner.
  ['a\u{200D}', true],
  ['a\u{200D}b', true],
  ['\u{200D}a', false],
  ['\u{200D}', false],
  // U+200C, the zero-width non-joiner.
  ['a\u{200C}', true],
  ['\u{200C}a', false],
  // U+200B, the zero-width space, is neither.
  ['a\u{200B}', false]
])

testCases('an empty string', [['', false]])

// The cases above have only a few of the characters in the Unicode tables.
Deno.test('isIdentifierName - every code point, first and second, as in Babel', () => {
  const codePoints = Array.from({ length: 0x110000 }, (_, codePoint) => codePoint)

  const differences = codePoints.filter(codePoint => {
    const character = String.fromCodePoint(codePoint)

    return [character, `a${character}`].some(
      name => isIdentifierName(name) !== babelIsIdentifierName(name)
    )
  })

  assertEquals(differences, [])
})
