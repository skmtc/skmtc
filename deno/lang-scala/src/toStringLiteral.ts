/** The six characters of the escape that Scala reads as the character with this code. */
const toEscape = (code: number): string =>
  `${String.fromCharCode(0x5c)}u${code.toString(16).padStart(4, '0')}`

/**
 * The characters that JSON writes as they are and that this package
 * writes as an escape: the controls from U+007F to U+009F, the two
 * Unicode line breaks (U+2028 and U+2029), and the byte order mark
 * (U+FEFF). The pattern is made from their codes, so that this file holds
 * none of them.
 */
const NEEDS_ESCAPE = new RegExp(
  `[${toEscape(0x7f)}-${toEscape(0x9f)}${toEscape(0x2028)}${toEscape(0x2029)}${toEscape(0xfeff)}]`,
  'g',
)

/**
 * A string of the document as a Scala string literal, in double quotes.
 *
 * A JSON string is a Scala string literal: each escape that JSON writes
 * (for a quote, a backslash, a line break, a control character) is one
 * that Scala reads. Half of a surrogate pair is written as its escape,
 * which is how a string of the JVM holds one. A few more characters are
 * written as their escape, so that no editor and no tool reads a line
 * break or a mark in the middle of a literal.
 */
export const toStringLiteral = (value: string): string =>
  JSON.stringify(value).replaceAll(NEEDS_ESCAPE, (character) => toEscape(character.charCodeAt(0)))
