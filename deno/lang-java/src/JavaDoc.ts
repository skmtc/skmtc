import type { Stringable } from '@skmtc/core/Stringable'
import { JavaList, type JavaListItem } from '@/src/JavaList.ts'

/**
 * Text of the document, as a doc comment can hold it.
 *
 * A doc comment is HTML with tags, inside a comment, inside a Java file.
 * Each of the three reads some characters as its own:
 *
 * - HTML reads `&`, `<` and `>`. They become entities.
 * - Javadoc reads `@` as the start of a tag: a line that starts with
 *   `@deprecated` marks the declaration. It becomes an entity.
 * - `*` and `/` together end the comment. The slash becomes an entity.
 * - Java reads a backslash and `u` as a Unicode escape in a comment too,
 *   and refuses a file where no character code follows: `C:\users`. The
 *   backslash becomes an entity.
 *
 * A NUL and a byte order mark (U+FEFF) are left out.
 */
export class JavaDocText {
  text: Stringable | undefined

  constructor(text: Stringable | undefined) {
    this.text = text
  }

  toString(): string {
    return `${this.text ?? ''}`
      .replaceAll(/[\0\uFEFF]/g, '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('@', '&#64;')
      .replaceAll('*/', '*&#47;')
      .replaceAll('\\u', '&#92;u')
      .trim()
  }
}

/** Arguments for {@link JavaDocParam}. */
export type JavaDocParamArgs = {
  /** The Java name of the component or the parameter. */
  name: string
  text: Stringable | undefined
}

/**
 * The description of one component of a record or one parameter of a
 * method: `@param id The id of the order.`
 *
 * Java has no comment on a record component, so a record describes each
 * of its components in its own doc comment. With no text it renders
 * nothing.
 */
export class JavaDocParam {
  name: string
  text: JavaDocText

  constructor({ name, text }: JavaDocParamArgs) {
    this.name = name
    this.text = new JavaDocText(text)
  }

  toString(): string {
    const text = `${this.text}`

    return text === '' ? '' : `@param ${this.name} ${text}`
  }
}

/** Arguments for {@link JavaDoc}. */
export type JavaDocArgs = {
  /** The text: a string of the document, or a producer of text, such as a list of paragraphs. */
  text?: Stringable | undefined
  params?: JavaListItem<JavaDocParam>[]
}

/**
 * A doc comment above a declaration or a member, with a line break after
 * it.
 *
 * ```java
 * /**
 *  * An order.
 *  *
 *  * @param id The id of the order.
 *  *\/
 * ```
 *
 * With no text and no parameter that has text, it renders nothing, so a
 * declaration with no description has no empty comment above it. It
 * reads its parameters when it renders.
 */
export class JavaDoc {
  text: JavaDocText
  params: JavaListItem<JavaDocParam>[]

  constructor({ text, params = [] }: JavaDocArgs = {}) {
    this.text = new JavaDocText(text)
    this.params = params
  }

  toString(): string {
    const params = JavaList.toLines(this.params.map(param => `${param ?? ''}`).filter(line => line !== ''))

    const content = `${JavaList.toParagraphs([this.text, params].filter(part => `${part}` !== ''))}`

    if (content === '') {
      return ''
    }

    const lines = JavaList.toLines(
      content.split(/\r?\n/).map(line => (line.trim() === '' ? ' *' : ` * ${line.trimEnd()}`))
    )

    return `/**
${lines}
 */
`
  }
}
