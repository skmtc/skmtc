import { bloodKeywords, bloodManifestNames, bloodReservedTypeNames } from '@/src/keywords.ts'

/** One word of a name: an acronym, or letters with their first capital, each with its digits. */
const WORD = /[A-Z]+(?![a-z])\d*|[A-Z]?[a-z]+\d*|\d+/g

/**
 * How many characters of a text a name keeps. Blood refuses a name of more
 * than 128. The rest is for what comes after: `_`, the counter of a name
 * scope, and the suffix of a file.
 */
const MAX_LENGTH = 100

/** A letter or a digit that is not ASCII. Blood has no form for it in a name. */
const NOT_ASCII = /[^\p{ASCII}\p{M}\p{P}\p{S}\p{Z}\p{C}]/gu

/**
 * A name of the document, as Blood writes it.
 *
 * - {@link toType}: a type (`CakePage`);
 * - {@link toVariant}: a variant of an enum (`RedVelvet`);
 * - {@link toField}: a field of a struct (`recipe_notes`);
 * - {@link toParameter}: a function or a parameter (`cake_id`);
 * - {@link toFileName}: a file (`cake_page`).
 *
 * Each form is a valid Blood name for any text. A name in Blood is ASCII:
 * an accent is left out (`café` is `cafe`), and any other letter is written
 * by its code point (`参` is `u53c2`). Two texts can give one name: a
 * {@link import('@/src/BloodNameScope.ts').BloodNameScope} makes the names
 * of one list unique.
 */
export class BloodName {
  words: string[]

  constructor(text: string) {
    const ascii = text
      .normalize('NFKD')
      .replaceAll(NOT_ASCII, letter => ` u${letter.codePointAt(0)?.toString(16)} `)

    // A letter by its code point is one word: `u53c2`.
    this.words = ascii
      .split(' ')
      .flatMap(part => /^u[0-9a-f]{2,6}$/.test(part) ? [part] : part.match(WORD) ?? [])
  }

  /** A type: `CakePage`. A name that generated code reads from `std` gets an underscore: `Map_`. */
  toType(): string {
    const name = this.#toPascal()

    return bloodReservedTypeNames.has(name) ? `${name}_` : name
  }

  /** A variant of an enum: `RedVelvet`. It is read through its enum, so only `Self` is reserved. */
  toVariant(): string {
    const name = this.#toPascal()

    return name === 'Self' ? 'Self_' : name
  }

  /**
   * A field of a struct: `recipe_notes`. A keyword is written `r#match`,
   * which is the name `match`, so its JSON key needs no attribute.
   */
  toField(): string {
    const name = this.#toSnake()

    return bloodKeywords.has(name) ? `r#${name}` : name
  }

  /**
   * A function or a parameter: `cake_id`. A keyword gets an underscore
   * (`match_`): the name of a parameter is in the path of a route too, which
   * has no `r#` form.
   */
  toParameter(): string {
    const name = this.#toSnake()

    return bloodKeywords.has(name) ? `${name}_` : name
  }

  /**
   * The name of a file: `cake_page`. Blood reads `package.blood` and
   * `workspace.blood` as the description of a package, and a name that ends
   * in `_tests` or `_spec` as a test. Such a name gets the word `file`.
   */
  toFileName(): string {
    const name = this.#toSnake()

    return bloodManifestNames.has(name) || /(^|_)(tests|spec)$/.test(name) ? `${name}_file` : name
  }

  #toPascal(): string {
    const name = this.words
      .map(word => `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`)
      .join('')

    return (/^[A-Z]/.test(name) ? name : `X${name}`).slice(0, MAX_LENGTH)
  }

  #toSnake(): string {
    const name = this.words.join('_').toLowerCase()

    return (/^[a-z]/.test(name) ? name : `x${name}`).slice(0, MAX_LENGTH)
  }
}
