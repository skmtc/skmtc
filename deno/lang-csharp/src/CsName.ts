import { csKeywords } from '@/src/keywords.ts'

/**
 * One word of a name: letters with their capitals, letters of a script
 * with no case, or digits. The digits that a name starts with are one word
 * with the lower case letters after them, so `2nd line` is `_2ndLine`.
 */
const WORD =
  /(?<=^[^\p{L}\p{Nd}]*)\p{Nd}+\p{Ll}*|\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lo}+|\p{Nd}+/gu

/** A character above U+FFFF. C# refuses one in a name, even when it is a letter. */
const ABOVE_BASIC_PLANE = /[\u{10000}-\u{10FFFF}]/gu

/**
 * A name of the document, as C# writes it.
 *
 * C# writes each word of a name with a capital, and an abbreviation as a
 * word: `petId` is `PetId`, and `api_url` is `ApiUrl`.
 *
 * The three forms are:
 *
 * - {@link toPascal}: a type, a property, a member of an enum, a
 *   namespace, a file (`PetId`);
 * - {@link toCamel}: a parameter, a local variable (`petId`);
 * - {@link toField}: a private field (`_petId`).
 *
 * Each form is a valid C# name for any text. Two texts can give one name
 * (`user-id` and `user_id`): a
 * {@link import('@/src/CsNameScope.ts').CsNameScope} makes the names of
 * one list unique.
 */
export class CsName {
  words: string[]

  constructor(text: string) {
    this.words = text.replaceAll(ABOVE_BASIC_PLANE, ' ').match(WORD) ?? []
  }

  /**
   * The Pascal case form: `PetId`. A name that would start with a digit
   * starts with an underscore (`_2fa`). A text with no letter and no digit
   * gives `_`.
   *
   * No C# keyword has a capital, so this form is never a keyword.
   */
  toPascal(): string {
    const name = this.words.map(word => new CsWord(word).toTitle()).join('')

    return /^\p{L}/u.test(name) ? name : `_${name}`
  }

  /**
   * The camel case form: `petId`. A keyword gets `@` before it
   * (`@class`), which is how C# writes a keyword as a name. A name that
   * would start with a digit starts with an underscore. A text with no
   * letter and no digit gives `_`.
   */
  toCamel(): string {
    const name = this.#toLowerFirst()

    if (csKeywords.has(name)) {
      return `@${name}`
    }

    return /^\p{L}/u.test(name) ? name : `_${name}`
  }

  /**
   * The form of a private field: `_petId`. The underscore makes it a name
   * for any text, and no keyword starts with one.
   */
  toField(): string {
    return `_${this.#toLowerFirst()}`
  }

  /** The first word in lower case, and each other word with a capital. */
  #toLowerFirst(): string {
    const [first = '', ...rest] = this.words

    return `${new CsWord(first).toLower()}${rest.map(word => new CsWord(word).toTitle()).join('')}`
  }
}

/** A character that a change of case can add, and that a C# name cannot start with. */
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{Nd}]/gu

/**
 * One word of a name.
 *
 * A change of case can add a character that is not a letter: the lower
 * case of the Turkish capital dotted I is `i` and a combining dot. So each
 * form leaves out what is not a letter or a digit.
 */
class CsWord {
  text: string

  constructor(text: string) {
    this.text = text
  }

  /** The word in lower case. */
  toLower(): string {
    return this.text.toLowerCase().replaceAll(NOT_LETTER_OR_DIGIT, '')
  }

  /** The word with a capital and lower case: `Id`, `Url`. */
  toTitle(): string {
    const [first = '', ...rest] = Array.from(this.text)

    return `${first.toUpperCase().replaceAll(NOT_LETTER_OR_DIGIT, '')}${new CsWord(rest.join('')).toLower()}`
  }
}
