import type { Maybe } from '@skmtc/core/Nothing'
import { List } from '@skmtc/core/List'
import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'

/** Constructor arguments for {@link ScalaDoc}. */
export type ScalaDocArgs = {
  /** What the declaration is. It can be a producer, which renders with the comment. */
  description: Maybe<Stringable>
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
  /** The description, and the `@param` lines below it. */
  content: List

  constructor({ description, params = [] }: ScalaDocArgs) {
    const lines = params.map(({ name, description }) =>
      description.map(() => new ScalaDocParam({ name, description }))
    )

    this.content = new List<Stringable>([description, new List(lines, '\n')], '\n\n')
  }

  // The description and the `@param` lines can be producers, and the
  // escapes, the lines and the form (one line or a block) come from their
  // text. That text is known only when the comment renders, so the work
  // is here and not in the constructor.
  toString(): string {
    const [first = '', ...rest] = `${this.content}`
      .replaceAll('*/', '*&#47;')
      .replaceAll('/*', '&#47;*')
      .trim()
      .split(/[ \t]*\r?\n/)

    if (first === '') {
      return ''
    }

    return rest.length === 0
      ? `/** ${first} */
`
      : `/** ${first}
${rest.map((line) => new ScalaDocLine(line)).join('\n')}
  */
`
  }
}

/** Constructor arguments for {@link ScalaDocParam}. */
export type ScalaDocParamArgs = {
  /** The Scala name of the field or the parameter. */
  name: string
  description: Maybe<Stringable>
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
    this.description = new ScalaIndented(description)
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
