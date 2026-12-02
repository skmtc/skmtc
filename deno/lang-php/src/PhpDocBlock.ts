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

/** Constructor arguments for {@link PhpDocBlock}. */
export type PhpDocBlockArgs = {
  /** The text of the comment, as the document has it. */
  description?: string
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
  description: string | undefined
  tags: PhpList<PhpDocTag>

  constructor({ description, tags = [] }: PhpDocBlockArgs) {
    this.description = description
    this.tags = PhpList.toLines(tags)
  }

  toString(): string {
    const text = (this.description ?? '').replaceAll('*/', '* /').trim()

    const paragraphs = PhpList.toParagraphs([
      text === '' ? undefined : text,
      this.tags.values.length === 0 ? undefined : this.tags
    ])

    if (paragraphs.values.length === 0) {
      return ''
    }

    const lines = `${paragraphs}`
      .split(/\r?\n/)
      .map(line => (line.trim() === '' ? ' *' : ` * ${line.trimEnd()}`))

    return `/**
${PhpList.toLines(lines)}
 */
`
  }
}
