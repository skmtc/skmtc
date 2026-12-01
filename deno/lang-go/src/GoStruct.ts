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

/**
 * The options of a tag whose field is not left out. The name `-` with no
 * option would leave the field out, so it gets an empty option: the
 * comma after `-` makes it a name.
 */
class GoTagOptions {
  values: string[]

  constructor({ name, options }: { name: string; options: string[] }) {
    this.values = name === '-' && options.length === 0 ? [''] : options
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

/**
 * A name that a struct tag can hold, for any package: no comma, quote,
 * backslash or backtick.
 */
const TAG_NAME = /^[^,"\\`]*$/

/**
 * A name that `encoding/json` reads from a tag (`isValidTag` in its
 * source): not empty, and each character is a letter, a digit, a space or
 * one of a fixed list of signs. For any other name, it uses the Go name
 * of the field as the JSON name, with no error.
 */
const JSON_TAG_NAME = /^[\p{L}\p{Nd} !#$%&()*+\-./:;<=>?@[\]^_{|}~]+$/u

/**
 * One key of a struct tag: `json:"name,omitzero"`.
 *
 * The packages that read a tag cut it at each comma and read the first
 * part as the name. Two names need care:
 *
 * - `-` alone means "leave this field out". A wire name of `-` is
 *   written `-,`. To leave a field out, pass `omit: true`: the tag is
 *   then `-` with no option, because `-` with an option is a name.
 * - A name that the tag cannot hold stops the run in the constructor:
 *   the package would read another name, with no error. For `json`, the
 *   rule is the one of `encoding/json`: a name is not empty, and has
 *   letters, digits, spaces and common signs only. For any other key, a
 *   name has no comma, quote, backslash or backtick.
 */
export class GoTag {
  key: string
  name: string
  options: string[]

  constructor({ key, name, options = [], omit = false }: GoTagArgs) {
    const rule = key === 'json' ? JSON_TAG_NAME : TAG_NAME

    if (!omit && !rule.test(name)) {
      throw new Error(
        `The name ${JSON.stringify(name)} cannot be in a '${key}' struct tag: it is empty, or it ` +
          `has a character that the tag cannot hold, and Go would read another name. Give the ` +
          `property another name with an overlay, or clone the generator and write the marshal ` +
          `code for it.`
      )
    }

    this.key = key
    this.name = omit ? '-' : name
    this.options = omit ? [] : new GoTagOptions({ name, options }).values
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
