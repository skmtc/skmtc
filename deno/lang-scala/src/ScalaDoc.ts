import { Maybe } from '@skmtc/core/Nothing'
import { List } from '@skmtc/core/List'
import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'

/** Constructor arguments for {@link ScalaDoc}. */
export type ScalaDocArgs = {
  /** What the declaration is. It can be a producer, which renders with the comment. */
  description?: Stringable
  /** One for each field or parameter. One with no description is left out. */
  params?: ScalaDocParamArgs[]
}

/**
 * A documentation comment above a declaration, with a line break after
 * it. The fields of a class and the parameters of a method are `@param`
 * lines of the comment of the declaration, where Scaladoc reads them.
 *
 * ```scala
 * /** A pet in the store.
 *   *
 *   * @param name
 *   *   The name of the pet.
 *   *\/
 * ```
 *
 * A comment with no text renders nothing, so a declaration with no
 * description has no empty comment above it.
 *
 * A comment of Scala can hold another one: `/*` in the text would open a
 * comment that nothing closes, and `*\/` would close this one. Both are
 * written with the HTML code of the slash, which the documentation tool
 * shows as a slash.
 */
export class ScalaDoc {
  description: Stringable | undefined
  params: List<ScalaDocParam> | undefined

  constructor({ description, params = [] }: ScalaDocArgs = {}) {
    const described = params.filter((param) => param.description !== undefined)

    this.description = description
    this.params = described.length === 0
      ? undefined
      : new List(described.map((param) => new ScalaDocParam(param)), '\n')
  }

  // The description and the `@param` lines can be producers, and the
  // escapes, the lines and the form (one line or a block) come from their
  // text. That text is known only when the comment renders, so the work
  // is here and not in the constructor.
  toString(): string {
    const [first = '', ...rest] = `${new List([Maybe.fromUndefined(this.description), Maybe.fromUndefined(this.params)], '\n\n')}`
      .replaceAll('*/', '*&#47;')
      .replaceAll('/*', '&#47;*')
      .trim()
      .split(/[ \t]*\r?\n/)

    const more = new List(rest.map((line) => new ScalaDocLine(line)), '\n')

    if (first === '') {
      return ''
    }

    return rest.length === 0
      ? `/** ${first} */
`
      : `/** ${first}
${more}
  */
`
  }
}

/** Constructor arguments for {@link ScalaDocParam}. */
export type ScalaDocParamArgs = {
  /** The Scala name of the field or the parameter. */
  name: string
  description: Stringable | undefined
}

/**
 * One field or parameter in the comment of its declaration, with the
 * description on the next line:
 *
 * ```scala
 * @param name
 *   The name of the pet.
 * ```
 */
export class ScalaDocParam {
  name: string
  description: ScalaIndented

  constructor({ name, description }: ScalaDocParamArgs) {
    this.name = name
    this.description = new ScalaIndented(description ?? '')
  }

  toString(): string {
    return `@param ${this.name}
${this.description}`
  }
}

/** A line of a comment after the first one, below the star of the first. */
class ScalaDocLine {
  text: string

  constructor(text: string) {
    this.text = text.trimEnd()
  }

  toString(): string {
    return this.text === '' ? '  *' : `  * ${this.text}`
  }
}
