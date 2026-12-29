/** The characters that a Blood string literal writes in another way. */
const ESCAPED = /["\\$\p{Cc}\p{Cf}\u2028\u2029]/gu

/**
 * A string of the document as a Blood string literal, in double quotes.
 *
 * A `$` starts an interpolation in Blood, so it is written `$$`. A control
 * character and a character that has no form of its own are written by
 * their code point: `\u{a}`.
 */
export class BloodStringLiteral {
  value: string

  constructor(value: string) {
    this.value = value
  }

  toString(): string {
    const text = this.value.toWellFormed().replaceAll(ESCAPED, character => {
      switch (character) {
        case '"':
        case '\\':
          return `\\${character}`
        case '$':
          return '$$'
        default:
          return `\\u{${character.codePointAt(0)?.toString(16)}}`
      }
    })

    return `"${text}"`
  }
}
