import { swiftKeywords, swiftReservedMembers, swiftReservedTypes } from '@/src/keywords.ts'

/**
 * One word of a name: letters with their capitals, letters of a script
 * with no case, or digits with the small letters after them (`2nd`).
 */
const WORD = /\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lo}+|\p{Nd}+\p{Ll}*/gu

/**
 * A name of the document, as Swift writes it.
 *
 * Swift names have no underscore and no dash between their words: a type
 * is in upper camel case, and a member is in lower camel case. Each word
 * is a capital and lower case, so `api_url` and `API-URL` both give
 * `ApiUrl` and `apiUrl`.
 *
 * The two forms are:
 *
 * - {@link toType}: a struct, an enum, a type alias (`OrderItem`);
 * - {@link toMember}: a property, a parameter, a case (`unitPrice`).
 *
 * Each form is a valid Swift name for any text. Two texts can give one
 * name (`user-id` and `user_id`): a
 * {@link import('@/src/SwiftNameScope.ts').SwiftNameScope} makes the names
 * of one list unique.
 */
export class SwiftName {
  words: string[]

  constructor(text: string) {
    this.words = text.match(WORD) ?? []
  }

  /**
   * The name of a type: `OrderItem`. A name that would start with a digit
   * starts with an underscore. A text with no letter and no digit gives
   * `Value`. A name that a type cannot have gets a trailing underscore
   * (`Type_`).
   */
  toType(): string {
    const name = this.words.map(word => new SwiftWord(word).toTitle()).join('') || 'Value'
    const started = /^\p{Nd}/u.test(name) ? `_${name}` : name

    return swiftReservedTypes.has(started) ? `${started}_` : started
  }

  /**
   * The name of a member: `unitPrice`. A name that would start with a
   * digit starts with an underscore. A text with no letter and no digit
   * gives `value`. A keyword is in backticks (`` `class` ``), and a name
   * that a member cannot have gets a trailing underscore (`self_`).
   */
  toMember(): string {
    const [first = '', ...rest] = this.words

    const name =
      [new SwiftWord(first).toLower(), ...rest.map(word => new SwiftWord(word).toTitle())].join('') ||
      'value'

    if (swiftReservedMembers.has(name)) {
      return `${name}_`
    }

    if (swiftKeywords.has(name)) {
      return `\`${name}\``
    }

    return /^\p{Nd}/u.test(name) ? `_${name}` : name
  }
}

/** A character that a change of case can add, and that a Swift name cannot start with. */
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{Nd}]/gu

/**
 * One word of a name.
 *
 * A change of case can add a character that is not a letter: the lower
 * case of the Turkish capital dotted I is `i` and a combining dot. So each
 * form leaves out what is not a letter or a digit.
 */
class SwiftWord {
  text: string

  constructor(text: string) {
    this.text = text
  }

  /** The word in lower case. */
  toLower(): string {
    return this.text.toLowerCase().replaceAll(NOT_LETTER_OR_DIGIT, '')
  }

  /** The word as a part of a name: a capital, and lower case after it. */
  toTitle(): string {
    // By code point: a letter outside the Basic Multilingual Plane is two units.
    const [first = '', ...rest] = Array.from(this.text)

    return `${first.toUpperCase().replaceAll(NOT_LETTER_OR_DIGIT, '')}${new SwiftWord(rest.join('')).toLower()}`
  }
}
