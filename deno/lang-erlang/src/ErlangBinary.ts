import { ErlangString } from '@/src/ErlangString.ts'

/** A character outside ASCII. */
// deno-lint-ignore no-control-regex
const NOT_ASCII = /[^\u0000-\u007f]/

/**
 * A string of the document as an Erlang binary: `<<"status">>`. It is the
 * form that `json:decode/1` gives a JSON key and a JSON string in, so it
 * is what a pattern matches them with.
 *
 * Text with a character outside ASCII gets the type `utf8`
 * (`<<"名前"/utf8>>`). With no type, Erlang takes one byte from each
 * character, which is not the text.
 */
export class ErlangBinary {
  text: string
  string: ErlangString

  constructor(text: string) {
    this.text = text
    this.string = new ErlangString(text)
  }

  toString(): string {
    return `<<${this.string}${NOT_ASCII.test(this.text) ? '/utf8' : ''}>>`
  }
}
