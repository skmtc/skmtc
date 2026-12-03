import { scalaKeywords, scalaMemberNames } from '@/src/keywords.ts'

/**
 * One word of a name: digits with the lower-case letters after them
 * (`2nd`), letters with their capitals, or letters of a script with no
 * case.
 */
const WORD = /\p{Nd}+\p{Ll}*|\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lo}+/gu

/**
 * A name of the document, as Scala writes it.
 *
 * The two forms are:
 *
 * - {@link toType}: a class, an enum, a case of an enum, a type alias
 *   (`PetId`);
 * - {@link toTerm}: a field, a parameter, a value (`petId`).
 *
 * Each form is a valid Scala name for any text. Two texts can give one
 * name (`user-id` and `user_id`): a
 * {@link import('@/src/ScalaNameScope.ts').ScalaNameScope} makes the names
 * of one list unique.
 */
export class ScalaName {
  words: string[]

  constructor(text: string) {
    this.words = text.match(WORD) ?? []
  }

  /**
   * The form of a type: `PetId`. A name that would not start with a
   * capital letter starts with `X`: a digit cannot start a name, and a
   * type that starts in lower case reads as a value in a pattern. A text
   * with no letter and no digit gives `X`.
   */
  toType(): string {
    const name = this.words.map((word) => new ScalaWord(word).toTitle()).join('')

    return /^\p{Lu}/u.test(name) ? name : `X${name}`
  }

  /**
   * The form of a field or a value: `petId`.
   *
   * - A keyword is in backticks, as Scala code writes one: `` `type` ``.
   * - A name that starts with a digit is in backticks too: `` `2fa` ``.
   * - A name of a member that every case class has gets the word `Value`
   *   after it (`notifyValue`): see
   *   {@link import('@/src/keywords.ts').scalaMemberNames}. An underscore
   *   after it would join the colon that follows: `notify_:` is one name.
   * - A text with no letter and no digit gives `x`.
   */
  toTerm(): string {
    const [first = '', ...rest] = this.words

    const name = [
      new ScalaWord(first).toLower(),
      ...rest.map((word) => new ScalaWord(word).toTitle()),
    ].join('')

    if (name === '') {
      return 'x'
    }

    if (scalaMemberNames.has(name)) {
      return `${name}Value`
    }

    return scalaKeywords.has(name) || /^\p{Nd}/u.test(name) ? `\`${name}\`` : name
  }
}

/** A character that a change of case can add, and that a plain Scala name cannot have. */
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{Nd}]/gu

/**
 * One word of a name.
 *
 * A change of case can add a character that is not a letter: the lower
 * case of the Turkish capital dotted I is `i` and a combining dot. So each
 * form leaves out what is not a letter or a digit.
 */
class ScalaWord {
  text: string

  constructor(text: string) {
    this.text = text
  }

  /** The word in lower case. */
  toLower(): string {
    return this.text.toLowerCase().replaceAll(NOT_LETTER_OR_DIGIT, '')
  }

  /** The word as a part of a name: a capital and lower case (`Api`, `Id`). */
  toTitle(): string {
    // By code point: a letter outside the Basic Multilingual Plane is two units.
    const [first = '', ...rest] = Array.from(this.text)

    return `${first.toUpperCase().replaceAll(NOT_LETTER_OR_DIGIT, '')}${
      new ScalaWord(rest.join('')).toLower()
    }`
  }
}
