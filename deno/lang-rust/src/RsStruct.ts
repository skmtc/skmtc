import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RsAttributes } from '@/src/RsAttribute.ts'
import { RsBlock } from '@/src/RsBlock.ts'
import { RsDocComment } from '@/src/RsDocComment.ts'

/**
 * The body of a struct: what follows the name in `pub struct Pet { … }`.
 *
 * ```rust
 * {
 *     pub id: i64,
 *     pub name: Option<String>,
 * }
 * ```
 *
 * It reads its fields when it renders. The columns are not aligned.
 */
export class RsStruct {
  body: RsBlock

  constructor(fields: (Stringable | Maybe<Stringable>)[]) {
    this.body = new RsBlock(fields)
  }

  toString(): string {
    return `${this.body}`
  }
}

/** Constructor arguments for {@link RsField}. */
export type RsFieldArgs = {
  /** The Rust name, in snake case. */
  name: string
  type: Stringable
  /** The attributes of the field, each a producer that ends with its own line break. */
  attributes?: (Stringable | Maybe<Stringable>)[]
  /** The comment above the field, or `nothing`. */
  description: Maybe<Stringable>
  /** Whether code outside the module reads the field: `pub`. Defaults to `true`. */
  exported?: boolean
}

/**
 * One field of a struct, with its comment and its attributes above it:
 *
 * ```rust
 * /// The name of the pet.
 * #[serde(rename = "petName")]
 * pub pet_name: String,
 * ```
 *
 * A field that is not `exported` is private to its module: `client: reqwest::Client,`.
 */
export class RsField {
  name: string
  type: Stringable
  attributes: RsAttributes
  comment: RsDocComment
  exported: boolean

  constructor({ name, type, attributes, description, exported = true }: RsFieldArgs) {
    this.name = name
    this.type = type
    this.exported = exported
    this.attributes = new RsAttributes(attributes)
    this.comment = new RsDocComment(description)
  }

  toString(): string {
    return `${this.comment}${this.attributes}${this.exported ? 'pub ' : ''}${this.name}: ${this.type},`
  }
}
