import { phpKeywords, phpReservedTypeNames } from '@/src/keywords.ts'

/**
 * One word of a name: letters with their capitals, letters of a script with
 * no case, or digits. Lower case letters after digits stay in the word of
 * the digits, so `2nd` is one word and not `2Nd`.
 */
const WORD = /\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lo}+|\p{Nd}+\p{Ll}*/gu

/**
 * A name of the document, as PHP writes it.
 *
 * The three forms are:
 *
 * - {@link toClassName}: a class, an interface, an enum, a trait
 *   (`OrderStatus`);
 * - {@link toCaseName}: a case of an enum (`InTransit`);
 * - {@link toVariableName}: a property, a parameter, a variable, with no
 *   `$` (`shipTo`).
 *
 * Each form is a valid PHP name for any text. A text with no letter and no
 * digit has no word, so it is named after its characters: `Empty` for the
 * empty text, and the code point of each character for any other (`+` is
 * `U43`).
 *
 * Two texts can give one name (`user-id` and `user_id`): a
 * {@link import('@/src/PhpNameScope.ts').PhpNameScope} makes the names of
 * one list unique.
 */
export class PhpName {
  words: string[]

  constructor(text: string) {
    const signs = text === ''
      ? ['Empty']
      : Array.from(text, (character) => `U${character.codePointAt(0)}`)

    this.words = text.match(WORD) ?? signs.join(' ').match(WORD) ?? []
  }

  /**
   * This name with the words of `text` after it: `Order` with `ship_to` is
   * the name of `OrderShipTo`. A part of a declaration that needs a name of
   * its own gets the name of its parent first.
   */
  with(text: string): PhpName {
    return new PhpName([...this.words, ...new PhpName(text).words].join(' '))
  }

  /**
   * The name of a class: `OrderStatus`. PHP reads the name of a class in
   * any case, so a name that is a keyword or one of PHP's own types in any
   * case gets a trailing underscore (`List_`, `String_`), as the classes
   * of `nikic/php-parser` have. A name that would start with a digit
   * starts with an underscore.
   */
  toClassName(): string {
    const name = this.#toPascalCase()
    const lower = name.toLowerCase()

    return phpKeywords.has(lower) || phpReservedTypeNames.has(lower) ? `${name}_` : name
  }

  /**
   * The name of a case of an enum: `InTransit`. A case can have the name
   * of any keyword but `class`: `Status::class` is the name of the enum.
   */
  toCaseName(): string {
    const name = this.#toPascalCase()

    return name.toLowerCase() === 'class' ? `${name}_` : name
  }

  /**
   * The name of a property, a parameter or a variable, with no `$`:
   * `shipTo`. A keyword is a valid name after `$`. `$this` is the object
   * itself, so `this` gets a trailing underscore.
   */
  toVariableName(): string {
    const [first = '', ...rest] = this.words

    const name = `${new PhpWord(first).toLower()}${
      rest.map((word) => new PhpWord(word).toTitle()).join('')
    }`

    const safe = name === 'this' ? 'this_' : name

    return /^[0-9]/.test(safe) ? `_${safe}` : safe
  }

  #toPascalCase(): string {
    const name = this.words.map((word) => new PhpWord(word).toTitle()).join('')

    return /^[0-9]/.test(name) ? `_${name}` : name
  }
}

/** A character that a change of case can add, and that is not a letter or a digit. */
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{Nd}]/gu

/**
 * One word of a name.
 *
 * A change of case can add a character that is not a letter: the lower
 * case of the Turkish capital dotted I is `i` and a combining dot. So each
 * form leaves out what is not a letter or a digit.
 */
class PhpWord {
  text: string

  constructor(text: string) {
    this.text = text
  }

  /** The word in lower case. */
  toLower(): string {
    return this.text.toLowerCase().replaceAll(NOT_LETTER_OR_DIGIT, '')
  }

  /** The word with a capital and lower case: `HTTP` is `Http`, as in `HttpClient`. */
  toTitle(): string {
    // By code point: a letter outside the Basic Multilingual Plane is two units.
    const [first = '', ...rest] = Array.from(this.text)

    return `${first.toUpperCase().replaceAll(NOT_LETTER_OR_DIGIT, '')}${
      new PhpWord(rest.join('')).toLower()
    }`
  }
}
