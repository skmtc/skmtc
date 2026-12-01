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
  /** The name on the wire. */
  name: string
  /** What follows the name: `omitzero`, `omitempty`. */
  options?: string[]
  /** Whether the package leaves the field out: the tag is then `key:"-"`. */
  omit?: boolean
}

/** The characters that a name in a struct tag cannot have. */
const TAG_BREAKERS = /[,"\\`]/

/**
 * One key of a struct tag: `json:"name,omitzero"`.
 *
 * The packages that read a tag cut it at each comma and read the first
 * part as the name. Two names need care:
 *
 * - `-` alone means "leave this field out". A wire name of `-` is
 *   written `-,`. To leave a field out, pass `omit: true`.
 * - A name with a comma, a quote, a backslash or a backtick cannot be in
 *   a tag: `encoding/json` would read another name, with no error. The
 *   constructor stops the run for such a name.
 */
export class GoTag {
  key: string
  name: string
  options: string[]

  constructor({ key, name, options = [], omit = false }: GoTagArgs) {
    if (TAG_BREAKERS.test(name)) {
      throw new Error(
        `The name ${JSON.stringify(name)} cannot be in a '${key}' struct tag: it has a comma, a ` +
          `quote, a backslash or a backtick, and Go would read another name. Give the property ` +
          `another name with an overlay, or clone the generator and write the marshal code for it.`
      )
    }

    this.key = key
    this.name = omit ? '-' : name
    // A trailing comma makes `-` a name.
    this.options = !omit && name === '-' && options.length === 0 ? [''] : options
  }

  toString(): string {
    return `${this.key}:${toStringLiteral([this.name, ...this.options].join(','))}`
  }
}

/**
 * The tag of a field, with the space before it: `` `json:"id" url:"id"` ``.
 * A field with no tags renders nothing.
 *
 * A tag is a raw string, in backticks. No {@link GoTag} holds a backtick.
 */
export class GoTags {
  tags: GoList<GoTag>

  constructor(tags: GoListItem<GoTag>[]) {
    this.tags = new GoList(tags, { separator: ' ' })
  }

  toString(): string {
    return this.tags.values.length === 0 ? '' : ` \`${this.tags}\``
  }
}
