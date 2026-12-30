import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { GoBlock } from '@/src/GoBlock.ts'
import { GoComment } from '@/src/GoComment.ts'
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

  constructor(fields: (Stringable | Maybe<Stringable>)[]) {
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
  tags?: (GoTag | GoOmitTag | Maybe<GoTag | GoOmitTag>)[]
  /** The comment above the field, or `nothing`. */
  description: Maybe<Stringable>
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
}

/**
 * A name that a struct tag can hold, for any package: no comma, quote,
 * backslash or backtick.
 */
const TAG_NAME = /^[^,"\\`]*$/

/**
 * A name that `encoding/json` reads from a tag (`isValidTag` in its
 * source): not empty, and each character is a letter, a digit, a space or
 * one of a fixed list of signs.
 */
const JSON_TAG_NAME = /^[\p{L}\p{Nd} !#$%&()*+\-./:;<=>?@[\]^_{|}~]+$/u

/**
 * Whether `encoding/json` reads this name from a `json` tag. For a name
 * it does not read (an empty name, `a'b`, `temp°C`), it uses the Go name
 * of the field as the JSON name, with no error.
 *
 * {@link GoTag} does not make this check: it takes any key, and it cannot
 * name the schema. A generator that writes `json` tags calls it on the
 * raw property name in its router case for an object, where it holds the
 * `stackTrail`, and throws there with the pointer of the schema.
 */
export const isJsonTagName = (name: string): boolean => JSON_TAG_NAME.test(name)

/**
 * One key of a struct tag: `json:"name,omitzero"`.
 *
 * The packages that read a tag cut it at each comma and read the first
 * part as the name. Two names need care:
 *
 * - `-` alone means "leave this field out". A wire name of `-` with no
 *   option is written `-,`. To leave a field out, use {@link GoOmitTag}.
 * - A name with a comma, a quote, a backslash or a backtick stops the run
 *   in the constructor: no tag can hold it. For the names that
 *   `encoding/json` does not read, see {@link isJsonTagName}.
 */
export class GoTag {
  key: string
  name: string
  options: string[]

  constructor({ key, name, options = [] }: GoTagArgs) {
    if (!TAG_NAME.test(name)) {
      throw new Error(
        `The name ${JSON.stringify(name)} cannot be in a '${key}' struct tag: it has a comma, a ` +
          `quote, a backslash or a backtick, and Go would read another name. Clone the ` +
          `generator and write the marshal code for this field.`
      )
    }

    this.key = key
    this.name = name
    this.options = options
  }

  toString(): string {
    const value = [this.name, ...this.options].join(',')

    // `-` alone leaves the field out: the comma makes it a name.
    return `${this.key}:${toStringLiteral(value === '-' ? '-,' : value)}`
  }
}

/**
 * The tag that makes a package leave the field out: `url:"-"`. It has no
 * name and no option, because `-` with an option is a field named `-`.
 */
export class GoOmitTag {
  key: string

  /** @param key The package that reads the tag: `json`, `url`. */
  constructor({ key }: { key: string }) {
    this.key = key
  }

  toString(): string {
    return `${this.key}:"-"`
  }
}

/**
 * The tag of a field, with the space before it: `` `json:"id" url:"id"` ``.
 * A field with no tags renders nothing.
 *
 * A tag is a raw string, in backticks. No {@link GoTag} holds a backtick.
 */
export class GoTags {
  tags: List<GoTag | GoOmitTag>

  constructor(tags: (GoTag | GoOmitTag | Maybe<GoTag | GoOmitTag>)[]) {
    this.tags = new List(tags, ' ')
  }

  toString(): string {
    return this.tags.isNothing() ? '' : ` \`${this.tags}\``
  }
}
