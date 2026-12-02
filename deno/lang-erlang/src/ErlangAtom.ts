import { ErlangQuoted } from '@/src/ErlangQuoted.ts'
import { isPlainAtom } from '@/src/keywords.ts'

/**
 * Text of the document as an Erlang atom: the key of a property in a map,
 * a value of an enum.
 *
 * The atom is the text itself, so that `json:encode/1` writes it back as
 * the same text. Text that Erlang does not read as an atom gets quotes:
 * `pending`, `'shippingAddress'`, `'in-progress'`, `'end'`.
 *
 * An atom holds at most {@link ErlangAtom.MAX_LENGTH} characters, where an
 * emoji is one character ({@link ErlangAtom.toLength}). Longer text stops
 * the run: the Erlang compiler refuses it (`illegal atom`).
 */
export class ErlangAtom {
  /** The most characters that an Erlang atom holds. */
  static MAX_LENGTH = 255

  value: string | ErlangQuoted

  /**
   * The number of characters of a text, as Erlang counts them: a character
   * outside the Basic Multilingual Plane (an emoji) is one, and not the two
   * units that `text.length` gives it.
   */
  static toLength(text: string): number {
    return Array.from(text).length
  }

  constructor(text: string) {
    const length = ErlangAtom.toLength(text)

    if (length > ErlangAtom.MAX_LENGTH) {
      throw new Error(
        `'${text.slice(0, 40)}…' cannot be an Erlang atom: an atom holds at most ` +
          `${ErlangAtom.MAX_LENGTH} characters, and this text has ${length}.`,
      )
    }

    this.value = isPlainAtom(text) ? text : new ErlangQuoted({ text, quote: "'" })
  }

  toString(): string {
    return `${this.value}`
  }
}
