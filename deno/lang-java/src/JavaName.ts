import { javaKeywords, javaObjectMethods } from '@/src/keywords.ts'

/**
 * The words of a name: a run of capitals (`HTTP`), a word with or
 * without its capital (`Server`, `id`), letters of a script with no case,
 * or digits with the lower-case letters after them (`2nd`, `3d`). Any
 * other character stands between two words.
 */
const WORD = /\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lo}+|\p{Nd}+\p{Ll}*/gu

/**
 * A name of the document, as Java writes it.
 *
 * | Form | For | `pet_id` | `HTTPServer` |
 * |---|---|---|---|
 * | {@link JavaName.toTypeName} | a record, an enum, a class | `PetId` | `HTTPServer` |
 * | {@link JavaName.toMemberName} | a component, a parameter, a method | `petId` | `httpServer` |
 * | {@link JavaName.toConstantName} | a constant of an enum | `PET_ID` | `HTTP_SERVER` |
 *
 * Each form is a valid Java name for any text. A word keeps the capitals
 * that the document gave it, so a type keeps the name its author chose.
 * A text with no letter and no digit gives `X`, `x` and `X`.
 *
 * A name can have several texts, and has the words of each in order:
 * `new JavaName('Order', 'ship_to').toTypeName()` is `OrderShipTo`. This
 * is how an inline schema gets the name of what holds it.
 */
export class JavaName {
  words: string[]

  constructor(...texts: string[]) {
    this.words = texts.flatMap(text => text.match(WORD) ?? [])
  }

  /** `PetId`: each word with a capital first. A digit first gets `_`. */
  toTypeName(): string {
    const name = this.words.map(word => new JavaWord(word).toTitle()).join('')

    return name === '' ? 'X' : new JavaStart(name).toString()
  }

  /**
   * `petId`: the first word in lower case, then each word with a capital
   * first. A reserved word and a method of `Object` get a trailing
   * underscore: `class_`, `hashCode_`.
   */
  toMemberName(): string {
    const [first = '', ...rest] = this.words

    const name = `${first.toLowerCase()}${rest.map(word => new JavaWord(word).toTitle()).join('')}`

    if (javaKeywords.has(name) || javaObjectMethods.has(name)) {
      return `${name}_`
    }

    return name === '' ? 'x' : new JavaStart(name).toString()
  }

  /** `PET_ID`: each word in capitals, with an underscore between. */
  toConstantName(): string {
    const name = this.words.map(word => word.toUpperCase()).join('_')

    return name === '' ? 'X' : new JavaStart(name).toString()
  }
}

/** One word of a name. */
class JavaWord {
  text: string

  constructor(text: string) {
    this.text = text
  }

  /** The word with a capital first. The other letters stay as they are. */
  toTitle(): string {
    // By code point: a letter outside the Basic Multilingual Plane is two units.
    const [first = '', ...rest] = Array.from(this.text)

    return `${first.toUpperCase()}${rest.join('')}`
  }
}

/** A name that Java can start: a name with a digit first gets `_`. */
class JavaStart {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return /^\p{Nd}/u.test(this.name) ? `_${this.name}` : this.name
  }
}
