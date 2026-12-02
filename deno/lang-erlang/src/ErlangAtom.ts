import { toQuoted } from '@/src/escape.ts'
import { isPlainAtom } from '@/src/keywords.ts'

/**
 * Text of the document as an Erlang atom: the key of a property in a map,
 * a value of an enum.
 *
 * The atom is the text itself, so that `json:encode/1` writes it back as
 * the same text. Text that Erlang does not read as an atom gets quotes:
 * `pending`, `'shippingAddress'`, `'in-progress'`, `'end'`.
 */
export class ErlangAtom {
  text: string

  constructor(text: string) {
    this.text = text
  }

  toString(): string {
    return isPlainAtom(this.text) ? this.text : toQuoted({ text: this.text, quote: "'" })
  }
}
