import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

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
  text: Stringable | Maybe<Stringable> | undefined

  constructor(text: Stringable | Maybe<Stringable> | undefined) {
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

/**
 * A paragraph of a doc comment after the first one: `<p>GET /pets`.
 *
 * Javadoc joins the lines of a comment into one paragraph, and a blank
 * line does not end it. A later paragraph starts with `<p>`. With no text
 * it renders nothing.
 */
export class JavaDocParagraph {
  text: JavaDocText

  constructor(text: Stringable | Maybe<Stringable>) {
    this.text = new JavaDocText(text)
  }

  toString(): string {
    const text = `${this.text}`

    return text === '' ? '' : `<p>${text}`
  }
}

/**
 * The description of what a method returns: `@return The pet.` With no
 * text it renders nothing.
 */
export class JavaDocReturn {
  text: JavaDocText

  constructor(text: Stringable | undefined) {
    this.text = new JavaDocText(text)
  }

  toString(): string {
    const text = `${this.text}`

    return text === '' ? '' : `@return ${text}`
  }
}

/**
 * The parts of a doc comment that have text, with a separator between
 * them. A part that renders nothing is left out, so it leaves no empty
 * line. It reads its parts when it renders.
 */
export class JavaDocParts {
  items: (Stringable | Maybe<Stringable>)[]
  separator: string

  constructor(items: (Stringable | Maybe<Stringable>)[], { separator }: { separator: string }) {
    this.items = items
    this.separator = separator
  }

  toString(): string {
    return this.items
      .map(item => `${item ?? ''}`)
      .filter(text => text !== '')
      .join(this.separator)
  }
}

/**
 * The lines of a doc comment: each line of the content after ` * `. An
 * empty line is ` *`.
 */
export class JavaDocLines {
  content: Stringable

  constructor(content: Stringable) {
    this.content = content
  }

  toString(): string {
    return `${this.content}`
      .split(/\r?\n/)
      .map(line => (line.trim() === '' ? ' *' : ` * ${line.trimEnd()}`))
      .join('\n')
  }
}

/** Arguments for {@link JavaDoc}. */
export type JavaDocArgs = {
  /** The first paragraph: a string of the document, or a producer of text. */
  text?: Stringable | undefined
  /** The text of each later paragraph. Each one starts with `<p>`. */
  paragraphs?: (Stringable | Maybe<Stringable>)[]
  params?: (JavaDocParam | Maybe<JavaDocParam>)[]
  /** What the method returns: the text of the `@return` line. */
  returns?: Stringable | undefined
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
 * A later paragraph starts with `<p>`, and a method says what it returns
 * after its parameters:
 *
 * ```java
 * /**
 *  * Find a pet by its id.
 *  *
 *  * <p>GET /pets/{petId}
 *  *
 *  * @param petId The id of the pet.
 *  * @return The pet.
 *  *\/
 * ```
 *
 * With no part that has text, it renders nothing, so a declaration with
 * no description has no empty comment above it. It reads its parts when
 * it renders.
 */
export class JavaDoc {
  /** The paragraphs, then the tags: `@param` for each parameter, and `@return`. */
  content: JavaDocParts

  constructor({ text, paragraphs = [], params = [], returns }: JavaDocArgs = {}) {
    this.content = new JavaDocParts(
      [
        new JavaDocText(text),
        ...paragraphs.map(paragraph => new JavaDocParagraph(paragraph)),
        new JavaDocParts([new JavaDocParts(params, { separator: '\n' }), new JavaDocReturn(returns)], {
          separator: '\n'
        })
      ],
      { separator: '\n\n' }
    )
  }

  toString(): string {
    const content = `${this.content}`

    return content === ''
      ? ''
      : `/**
${new JavaDocLines(content)}
 */
`
  }
}
