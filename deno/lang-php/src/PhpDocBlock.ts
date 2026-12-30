import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link PhpDocTag}. */
export type PhpDocTagArgs = {
  /** The name of the tag, with no `@`: `var`, `param`, `return`. */
  name: string
  /** What follows the name: a type, or a type and a variable. */
  value: Stringable
}

/**
 * One tag of a doc comment: `@var list<OrderItem>`.
 *
 * A PHP type says `array` and no more. The tag says what the array holds,
 * for PHPStan, Psalm and an editor.
 */
export class PhpDocTag {
  name: string
  value: Stringable

  constructor({ name, value }: PhpDocTagArgs) {
    this.name = name
    this.value = value
  }

  toString(): string {
    return `@${this.name} ${this.value}`
  }
}

/** Constructor arguments for {@link PhpDocParam}. */
export type PhpDocParamArgs = {
  /** The type, as a doc comment writes it: `list<string>|null`. */
  type: Stringable
  /** The name of the parameter, with no `$`. */
  name: string
}

/** What a `@param` tag says: the type and the parameter (`list<string>|null $tags`). */
export class PhpDocParam {
  type: Stringable
  name: string

  constructor({ type, name }: PhpDocParamArgs) {
    this.type = type
    this.name = name
  }

  toString(): string {
    return `${this.type} $${this.name}`
  }
}

/** Constructor arguments for {@link PhpDocBlock}. */
export type PhpDocBlockArgs = {
  /**
   * The text of the comment, a string of the document or a producer that renders the text, or
   * `nothing` for a comment with tags only.
   */
  description: Maybe<Stringable>
  /** The tags below the text. A `Nothing` is an absent tag. */
  tags?: (PhpDocTag | Maybe<PhpDocTag>)[]
}

/**
 * A doc comment above a declaration, a property or a method, with a line
 * break after it.
 *
 * ```php
 * /**
 *  * The lines of the order.
 *  *
 *  * @var list<OrderItem>
 *  *\/
 * ```
 *
 * A comment with no text and no tag renders nothing, so a declaration
 * with no description has no empty comment above it.
 *
 * The two characters that end a comment are written with a space between
 * them: text of the document cannot end the comment.
 */
export class PhpDocBlock {
  /** The text and the tags, with a blank line between them. */
  paragraphs: List
  body: PhpDocLines

  constructor({ description, tags = [] }: PhpDocBlockArgs) {
    this.paragraphs = new List<Stringable>([
      new PhpDocText(description),
      new List(tags, '\n'),
    ], '\n\n')

    this.body = new PhpDocLines(this.paragraphs)
  }

  toString(): string {
    return this.paragraphs.isNothing() ? '' : `/**
${this.body}
 */
`
  }
}

/**
 * The text of a doc comment. The two characters that end a comment are
 * written with a space between them, so text of the document cannot end
 * the comment. A `List` leaves out a text that is absent or empty.
 *
 * The text can be a producer that gets its value later, so it is read when
 * the comment renders.
 */
export class PhpDocText {
  text: Maybe<Stringable>

  constructor(text: Maybe<Stringable>) {
    this.text = text
  }

  /** Whether there is no text to write. */
  isNothing(): boolean {
    return `${this}` === ''
  }

  toString(): string {
    return `${this.text}`.replaceAll('*/', '* /').trim()
  }
}

/**
 * The lines of a doc comment, between its first and its last line: each
 * line of the content with ` * ` before it, and ` *` for an empty line.
 *
 * ```php
 *  * The lines of the order.
 *  *
 *  * @var list<OrderItem>
 * ```
 */
export class PhpDocLines {
  content: Stringable

  constructor(content: Stringable) {
    this.content = content
  }

  toString(): string {
    return `${this.content}`
      .split(/\r?\n/)
      .map((line) => (line.trim() === '' ? ' *' : ` * ${line.trimEnd()}`))
      .join('\n')
  }
}
