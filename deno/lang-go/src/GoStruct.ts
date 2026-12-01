import type { Stringable } from '@skmtc/core'
import { GoBlock } from '@/src/GoBlock.ts'
import { GoComment } from '@/src/GoComment.ts'
import { GoList, type GoListItem } from '@/src/GoList.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/**
 * A struct type: what follows the name in `type Pet struct { … }`.
 *
 * ```go
 * struct {
 * 	ID int64 `json:"id"`
 * 	Name *string `json:"name,omitzero"`
 * }
 * ```
 *
 * The columns are not aligned: `gofmt` does that.
 */
export class GoStruct {
  body: GoBlock

  constructor(fields: GoListItem<Stringable>[]) {
    this.body = new GoBlock(fields, { separator: '\n' })
  }

  toString(): string {
    return `struct ${this.body}`
  }
}

/** Constructor arguments for {@link GoField}. */
export type GoFieldArgs = {
  /** The Go name. An exported name starts with a capital. */
  name: string
  type: Stringable
  tags?: GoListItem<GoTag>[]
  description?: string
}

/**
 * One field of a struct, with its comment above it:
 *
 * ```go
 * // The name of the pet.
 * Name string `json:"name"`
 * ```
 */
export class GoField {
  name: string
  type: Stringable
  tags: GoTags
  comment: GoComment

  constructor({ name, type, tags = [], description }: GoFieldArgs) {
    this.name = name
    this.type = type
    this.tags = new GoTags(tags)
    this.comment = new GoComment(description)
  }

  toString(): string {
    return `${this.comment}${this.name} ${this.type}${this.tags}`
  }
}

/** Constructor arguments for {@link GoTag}. */
export type GoTagArgs = {
  /** The package that reads the tag: `json`, `url`. */
  key: string
  /** The name on the wire, or `-` for a field that the package leaves out. */
  name: string
  /** What follows the name: `omitzero`, `omitempty`. */
  options?: string[]
}

/** One key of a struct tag: `json:"name,omitzero"`. */
export class GoTag {
  key: string
  name: string
  options: string[]

  constructor({ key, name, options = [] }: GoTagArgs) {
    this.key = key
    this.name = name
    this.options = options
  }

  toString(): string {
    return `${this.key}:${toStringLiteral([this.name, ...this.options].join(','))}`
  }
}

/**
 * The tag of a field, with the space before it: `` `json:"id" url:"id"` ``.
 * A field with no tags renders nothing.
 *
 * A tag is a raw string, in backticks. A raw string cannot hold a
 * backtick, so a tag with one is written in double quotes.
 */
export class GoTags {
  tags: GoList<GoTag>

  constructor(tags: GoListItem<GoTag>[]) {
    this.tags = new GoList(tags, { separator: ' ' })
  }

  toString(): string {
    if (this.tags.values.length === 0) {
      return ''
    }

    const text = `${this.tags}`

    return text.includes('`') ? ` ${toStringLiteral(text)}` : ` \`${text}\``
  }
}
