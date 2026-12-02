/** The escapes that Rust has a short form for, by code point. */
const SHORT_ESCAPES: ReadonlyMap<number, string> = new Map([
  [0x5c, String.raw`\\`],
  [0x22, String.raw`\"`],
  [0x0a, String.raw`\n`],
  [0x0d, String.raw`\r`],
  [0x09, String.raw`\t`],
  [0x00, String.raw`\0`]
])

/**
 * The characters that a Rust string cannot hold as they are, or that a
 * reader cannot see: the backslash, the quote, each control character,
 * the two line separators of Unicode (U+2028, U+2029) and the byte order
 * mark (U+FEFF). The pattern is made from code points, so that this file
 * holds none of them.
 */
const ESCAPED = new RegExp(
  String.raw`[\\"\p{Cc}${String.fromCharCode(0x2028, 0x2029, 0xfeff)}]`,
  'gu'
)

/**
 * A string of the document as a Rust string literal, in double quotes.
 *
 * Rust does not read the escapes of JSON: it has no `\b`, no `\f` and no
 * escape of four hex digits. So each character that needs an escape gets
 * a Rust one: its short form (a line break, a quote), or `\u{…}` with its
 * code point.
 *
 * Half of a surrogate pair is not a character, and Rust has no escape for
 * it. It becomes U+FFFD, the replacement character.
 */
export const toStringLiteral = (value: string): string => {
  const text = value.toWellFormed().replaceAll(ESCAPED, character => {
    const codePoint = character.codePointAt(0) ?? 0

    return SHORT_ESCAPES.get(codePoint) ?? `\\u{${codePoint.toString(16)}}`
  })

  return `"${text}"`
}

/**
 * A text of the document as a Rust string literal, for a producer that
 * holds it: the field keeps the text, and the literal is written when the
 * producer renders.
 */
export class RsStringLiteral {
  value: string

  constructor(value: string) {
    this.value = value
  }

  toString(): string {
    return toStringLiteral(this.value)
  }
}
