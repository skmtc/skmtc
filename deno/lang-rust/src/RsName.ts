import { rustKeywords, rustReservedTypeNames } from '@/src/keywords.ts'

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
 * The forms are:
 *
 * - {@link toPascal}: a struct, an enum, an alias (`PetId`), and
 *   {@link toVariant} for a variant of an enum;
 * - {@link toSnake}: a field, a function, a parameter (`pet_id`);
 * - {@link toModuleName}: a module and its file (`pet_id`).
 *
 * Each form is a valid Rust name for any text. A name that Rust keeps for
 * itself gets a trailing underscore (`type_`, `Result_`), which is the one
 * form that every keyword has. Two texts can give one name (`user-id` and
 * `user_id`): a {@link import('@/src/RsNameScope.ts').RsNameScope} makes
 * the names of one list unique.
 */
export class RsName {
  words: string[]

  constructor(text: string) {
    this.words = text.match(WORD) ?? []
  }

  /**
   * The form of a type: `PetId`. A name that would start with a digit
   * starts with `X`, and a text with no letter and no digit gives `X`. A
   * keyword (`Self`) and a name that Rust code reads with no path
   * (`Option`, `Result`) get a trailing underscore.
   */
  toPascal(): string {
    const name = this.toVariant()

    return rustReservedTypeNames.has(name) ? `${name}_` : name
  }

  /**
   * The form of a variant of an enum: `InTransit`. It is the form of a
   * type, but a variant is read after the name of its enum
   * (`Value::String`), so it can have a name that Rust code reads with no
   * path.
   */
  toVariant(): string {
    const name = this.words.map(word => new RsWord(word).toTitle()).join('')

    if (rustKeywords.has(name)) {
      return `${name}_`
    }

    return /^\p{L}/u.test(name) ? name : `X${name}`
  }

  /**
   * The form of a field: `pet_id`. A keyword gets a trailing underscore
   * (`type_`). A name that would start with a digit starts with `x`
   * (`x2nd_line`), as a type starts with `X`: a leading underscore says
   * that a name is not read. A text with no letter and no digit gives `x`:
   * `_` alone is not a name that code can read.
   */
  toSnake(): string {
    const name = this.words.map(word => new RsWord(word).toLower()).join('_')

    if (name === '') {
      return 'x'
    }

    if (rustKeywords.has(name)) {
      return `${name}_`
    }

    return /^\p{Nd}/u.test(name) ? `x${name}` : name
  }

  /**
   * The form of a module, which is also the name of its file: `pet_id`.
   * A script with no case has one form for a type and for a module
   * (`参数`), and Rust refuses a module and a type of one name in one
   * place. Such a module gets `_mod` at its end.
   */
  toModuleName(): string {
    const name = this.toSnake()

    return name === this.toPascal() ? `${name}_mod` : name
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
