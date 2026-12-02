import { rustKeywords, rustPathKeywords } from '@/src/keywords.ts'

/**
 * One word of a name: capitals, or a capital and what follows it in lower
 * case, or letters of a script with no case. A digit is a part of the
 * word that it is in, as Rust names have it: `line1`, `sha256`.
 */
const WORD = /\p{Lu}+(?!\p{Ll})\p{Nd}*|\p{Lu}?[\p{Ll}\p{Nd}]+|\p{Lo}+/gu

/**
 * A name of the document, as Rust writes it.
 *
 * Rust has one case for each kind of name, and the compiler warns about
 * any other: a type and a variant are in upper camel case, and a field, a
 * function and a module are in snake case. An acronym is one word: `petID`
 * is `PetId` or `pet_id`.
 *
 * The three forms are:
 *
 * - {@link toPascal}: a struct, an enum, a variant, an alias (`PetId`);
 * - {@link toSnake}: a field, a function, a parameter (`pet_id`);
 * - {@link toModuleName}: a module and its file (`pet_id`).
 *
 * Each form is a valid Rust name for any text. Two texts can give one name
 * (`user-id` and `user_id`): a {@link import('@/src/RsNameScope.ts').RsNameScope}
 * makes the names of one list unique.
 */
export class RsName {
  words: string[]

  constructor(text: string) {
    this.words = text.match(WORD) ?? []
  }

  /**
   * The form of a type: `PetId`. A name that would start with a digit
   * starts with `X`. `Self` is a keyword with no raw form, and gets a
   * trailing underscore. A text with no letter and no digit gives `X`.
   */
  toPascal(): string {
    const name = this.words.map(word => new RsWord(word).toTitle()).join('')

    if (rustKeywords.has(name)) {
      return `${name}_`
    }

    return /^\p{L}/u.test(name) ? name : `X${name}`
  }

  /**
   * The form of a field: `pet_id`. A keyword is written in its raw form
   * (`r#type`), which is the same name to Rust and to serde. A keyword
   * with no raw form gets a trailing underscore (`self_`). A name that
   * would start with a digit starts with an underscore. A text with no
   * letter and no digit gives `x`: `_` alone is not a name that code can
   * read.
   */
  toSnake(): string {
    const name = this.#toSnakeWords()

    if (rustPathKeywords.has(name)) {
      return `${name}_`
    }

    return rustKeywords.has(name) ? `r#${name}` : name
  }

  /**
   * The form of a module, which is also the name of its file: `pet_id`.
   * A keyword gets a trailing underscore (`type_`), so that the file has
   * a plain name and no module is named `mod`.
   */
  toModuleName(): string {
    const name = this.#toSnakeWords()

    return rustKeywords.has(name) ? `${name}_` : name
  }

  #toSnakeWords(): string {
    const name = this.words.map(word => new RsWord(word).toLower()).join('_')

    if (name === '') {
      return 'x'
    }

    return /^\p{Nd}/u.test(name) ? `_${name}` : name
  }
}

/** A character that a change of case can add, and that a Rust name cannot have. */
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{Nd}]/gu

/**
 * One word of a name.
 *
 * A change of case can add a character that is not a letter: the lower
 * case of the Turkish capital dotted I is `i` and a combining dot. So each
 * form leaves out what is not a letter or a digit.
 */
class RsWord {
  text: string

  constructor(text: string) {
    this.text = text
  }

  /** The word in lower case. */
  toLower(): string {
    return this.text.toLowerCase().replaceAll(NOT_LETTER_OR_DIGIT, '')
  }

  /** The word as a part of a type name: a capital, then lower case. */
  toTitle(): string {
    // By code point: a letter outside the Basic Multilingual Plane is two units.
    const [first = '', ...rest] = Array.from(this.text)

    return `${first.toUpperCase().replaceAll(NOT_LETTER_OR_DIGIT, '')}${new RsWord(rest.join('')).toLower()}`
  }
}
