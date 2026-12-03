/** The characters that end a line in C#, besides the ones that JSON writes as an escape. */
const LINE_END = /[\u0085\u2028\u2029]/g

/**
 * A string of the document as a C# string literal, in double quotes:
 * `"pet_id"`.
 *
 * A JSON string is a C# regular string: each escape that JSON writes (for
 * a quote, a backslash, a line break, a control character) is one that C#
 * reads. Two kinds of character need more:
 *
 * - half of a surrogate pair, which is not a character. It becomes U+FFFD,
 *   the replacement character;
 * - U+0085, U+2028 and U+2029, which C# reads as the end of a line, and
 *   refuses inside a string. Each is written as its escape.
 */
export class CsStringLiteral {
  value: string

  constructor(value: string) {
    this.value = value
  }

  toString(): string {
    return JSON.stringify(this.value.toWellFormed()).replaceAll(
      LINE_END,
      character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
    )
  }
}
