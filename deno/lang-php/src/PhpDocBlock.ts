import type { Stringable } from '@skmtc/core/Stringable'
import { PhpList, type PhpListItem } from '@/src/PhpList.ts'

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
  /** The text of the comment: a string of the document, or a producer that renders the text. */
  description?: Stringable
  /** The tags below the text. `undefined` and `null` are absent tags. */
  tags?: PhpListItem<PhpDocTag>[]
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
  description: Stringable | undefined
  tags: PhpList<PhpDocTag>

  constructor({ description, tags = [] }: PhpDocBlockArgs) {
    this.description = description
    this.tags = PhpList.toLines(tags)
  }

  toString(): string {
    const text = `${this.description ?? ''}`.replaceAll('*/', '* /').trim()

    const paragraphs = PhpList.toParagraphs([
      text === '' ? undefined : text,
      this.tags.values.length === 0 ? undefined : this.tags,
    ])

    if (paragraphs.values.length === 0) {
      return ''
    }

    const lines = `${paragraphs}`
      .split(/\r?\n/)
      .map((line) => (line.trim() === '' ? ' *' : ` * ${line.trimEnd()}`))

    return `/**
${PhpList.toLines(lines)}
 */
`
  }
}
