import type { Stringable } from '@skmtc/core/Stringable'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/**
 * A text as a Rust string literal, in double quotes and with the escapes
 * of Rust: `"a \"b\""`.
 *
 * The field keeps the text, and the literal is written when the producer
 * renders. The text is a string of the document, or a producer that
 * writes a text of its own, such as the message of an error.
 */
export class RsStringLiteral {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return toStringLiteral(`${this.value}`)
  }
}
