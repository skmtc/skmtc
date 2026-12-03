import { erlangReservedWords } from '@/src/keywords.ts'

/** One word of a name: letters with their capitals, or digits. */
const WORD = /[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+/g

/** A character that is not in ASCII, such as the mark that is left of an accent. */
// deno-lint-ignore no-control-regex
const NOT_ASCII = /[^\u0000-\u007f]/g

/**
 * A name of the document, as Erlang writes a name of its own.
 *
 * {@link toAtom} gives the name of a module, a function or a type
 * (`pet_status`), and {@link toVariable} the name of a variable (`PetId`).
 *
 * It is a valid Erlang name for any text, in ASCII: the name of a
 * module is the name of its file, and Erlang allows no character above
 * Latin-1 in it. A letter with an accent gives the letter (`é` is `e`),
 * and a letter of another script gives nothing. Two texts can give one
 * name: `pet-id` and `pet_id`, `Segment` and `SEGMENT`.
 *
 * The key of a property and a value of an enum do not use this class:
 * they are atoms of the text itself
 * ({@link import('@/src/ErlangAtom.ts').ErlangAtom}).
 */
export class ErlangName {
  words: string[]

  constructor(text: string) {
    this.words = text.normalize('NFKD').replaceAll(NOT_ASCII, '').match(WORD) ?? []
  }

  /**
   * The name of a module, a function or a type: `pet_status`. Erlang
   * reads it as an atom with no quotes. A name that would start with a
   * digit starts with `x`, a reserved word gets a trailing underscore
   * (`end_`), and a text with no letter and no digit gives `x`.
   */
  toAtom(): string {
    const name = this.words.map((word) => word.toLowerCase()).join('_')

    if (erlangReservedWords.has(name)) {
      return `${name}_`
    }

    return /^[a-z]/.test(name) ? name : `x${name}`
  }

  /**
   * The name of a variable: `PetId`. Erlang reads a name that starts with
   * a capital letter as a variable, so no reserved word is one. A name that
   * would start with a digit starts with `X`, and a text with no letter and
   * no digit gives `X`.
   */
  toVariable(): string {
    const name = this.words
      .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`)
      .join('')

    return /^[A-Z]/.test(name) ? name : `X${name}`
  }
}
