import { rubyKeywords, rubyObjectMethods } from '@/src/keywords.ts'

/**
 * One word of a name: letters with their capitals, or letters of a script
 * with no case, with the digits that follow them. Digits with no letter
 * before them start a word, which keeps the small letters that follow
 * them: `2nd`, `3d`.
 */
const WORD = /\p{Lu}+(?!\p{Ll})\p{Nd}*|\p{Lu}?\p{Ll}+\p{Nd}*|\p{Lo}+\p{Nd}*|\p{Nd}+\p{Ll}*/gu

/**
 * A name of the document, as Ruby writes it.
 *
 * Ruby reads the first letter of a name: a capital starts a constant,
 * and any other letter starts a variable or a method. The four forms are:
 *
 * - {@link toConstant}: a class, a module (`OrderItem`, `HTTPClient`);
 * - {@link toScreaming}: a constant that holds a value (`IN_STOCK`);
 * - {@link toSnake}: a method, a member, a parameter, a variable
 *   (`shipping_address`);
 * - {@link toFileName}: a file (`order_item`).
 *
 * Each form is a valid Ruby name for any text. Two texts can give one
 * name (`user-id` and `user_id`): a
 * {@link import('@/src/RubyNameScope.ts').RubyNameScope} makes the names
 * of one list unique.
 */
export class RubyName {
  words: string[]

  constructor(text: string) {
    this.words = text.match(WORD) ?? []
  }

  /**
   * The name of a class or a module: `OrderItem`. A word in capitals
   * stays in capitals (`HTTPClient`), as the Ruby style guide writes an
   * acronym. A constant starts with a capital letter, so a name that
   * would start with a digit, or with a letter of a script that has no
   * capitals, starts with `X`. A text with no letter and no digit gives
   * `X`.
   */
  toConstant(): string {
    const name = this.words.map(word => new RubyWord(word).toTitle()).join('')

    return /^\p{Lu}/u.test(name) ? name : `X${name}`
  }

  /**
   * The name of a constant that holds a value: `IN_STOCK`. A name that
   * would not start with a capital letter starts with `X_`: `X_404`. A
   * text with no letter and no digit gives `X`.
   */
  toScreaming(): string {
    const name = this.words.map(word => new RubyWord(word).toUpper()).join('_')

    if (name === '') {
      return 'X'
    }

    return /^\p{Lu}/u.test(name) ? name : `X_${name}`
  }

  /**
   * The name of a method, a member, a parameter or a variable:
   * `shipping_address`. A keyword gets a trailing underscore (`class_`,
   * `end_`). A name that would start with a digit starts with `x_`:
   * `x_1`. An underscore alone before it would not do: Ruby keeps `_1`
   * to `_9` for the parameters of a block. A text with no letter and no
   * digit gives `x`: `_` alone is the name that Ruby gives to a value
   * that code does not read.
   */
  toSnake(): string {
    const name = this.words.map(word => new RubyWord(word).toLower()).join('_')

    if (rubyKeywords.has(name)) {
      return `${name}_`
    }

    if (name === '') {
      return 'x'
    }

    return /^[\p{Ll}\p{Lo}]/u.test(name) ? name : `x_${name}`
  }

  /**
   * The name of a member of a value: {@link toSnake}, and a trailing
   * underscore for a name that a method of every Ruby value has
   * (`class_`, `hash_`). A member `class` would replace `order.class`.
   */
  toMember(): string {
    const name = this.toSnake()

    return rubyObjectMethods.has(name) ? `${name}_` : name
  }

  /**
   * The form of a file name: `order_item`. Ruby file names are in lower
   * case, with underscores between the words. A text with no letter and
   * no digit gives `x`.
   */
  toFileName(): string {
    const name = this.words.map(word => new RubyWord(word).toLower()).join('_')

    return name === '' ? 'x' : name
  }
}

/** A character that a change of case can add, and that a Ruby name cannot have. */
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{Nd}]/gu

/**
 * One word of a name.
 *
 * A change of case can add a character that is not a letter: the lower
 * case of the Turkish capital dotted I is `i` and a combining dot. So
 * each form leaves out what is not a letter or a digit.
 */
class RubyWord {
  text: string

  constructor(text: string) {
    this.text = text
  }

  /** The word in lower case. */
  toLower(): string {
    return this.text.toLowerCase().replaceAll(NOT_LETTER_OR_DIGIT, '')
  }

  /** The word in capitals. */
  toUpper(): string {
    return this.text.toUpperCase().replaceAll(NOT_LETTER_OR_DIGIT, '')
  }

  /** The word as a part of a constant: an acronym as it is, or a capital and lower case. */
  toTitle(): string {
    // By code point: a letter outside the Basic Multilingual Plane is two units.
    const [first = '', ...rest] = Array.from(this.text)

    return /^\p{Lu}{2,}\p{Nd}*$/u.test(this.text)
      ? this.text
      : `${first.toUpperCase().replaceAll(NOT_LETTER_OR_DIGIT, '')}${new RubyWord(rest.join('')).toLower()}`
  }
}
