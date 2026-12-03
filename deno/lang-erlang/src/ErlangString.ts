import { ErlangQuoted } from '@/src/ErlangQuoted.ts'

/**
 * A string of the document as an Erlang string literal, in double quotes:
 * `"A \"pet\"."`.
 *
 * An Erlang string is a list of characters. For the text of a JSON key or
 * a JSON value, which `json:decode/1` gives as a binary, use
 * {@link import('@/src/ErlangBinary.ts').ErlangBinary}.
 */
export class ErlangString {
  quoted: ErlangQuoted

  constructor(text: string) {
    this.quoted = new ErlangQuoted({ text, quote: '"' })
  }

  toString(): string {
    return `${this.quoted}`
  }
}
