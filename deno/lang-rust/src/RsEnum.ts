import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RsAttributes } from '@/src/RsAttribute.ts'
import { RsBlock } from '@/src/RsBlock.ts'
import { RsDocComment } from '@/src/RsDocComment.ts'

/**
 * The body of an enum: what follows the name in `pub enum Status { … }`.
 *
 * ```rust
 * {
 *     Pending,
 *     Shipped,
 * }
 * ```
 *
 * It reads its variants when it renders.
 */
export class RsEnum {
  body: RsBlock

  constructor(variants: (Stringable | Maybe<Stringable>)[]) {
    this.body = new RsBlock(variants)
  }

  toString(): string {
    return `${this.body}`
  }
}

/** Constructor arguments for {@link RsUnitVariant}. */
export type RsUnitVariantArgs = {
  /** The Rust name, in upper camel case. */
  name: string
  /** The attributes of the variant, each a producer that ends with its own line break. */
  attributes?: (Stringable | Maybe<Stringable>)[]
  /** The comment above the variant, or `nothing`. */
  description: Maybe<Stringable>
}

/**
 * A variant with no value: one value of a list of values.
 *
 * ```rust
 * #[serde(rename = "in-transit")]
 * InTransit,
 * ```
 */
export class RsUnitVariant {
  name: string
  attributes: RsAttributes
  comment: RsDocComment

  constructor({ name, attributes, description }: RsUnitVariantArgs) {
    this.name = name
    this.attributes = new RsAttributes(attributes)
    this.comment = new RsDocComment(description)
  }

  toString(): string {
    return `${this.comment}${this.attributes}${this.name},`
  }
}

/** Constructor arguments for {@link RsTupleVariant}. */
export type RsTupleVariantArgs = RsUnitVariantArgs & {
  /** The type of the value that the variant holds. */
  type: Stringable
}

/**
 * A variant that holds one value: one type of a list of types.
 *
 * ```rust
 * Cat(Cat),
 * ```
 */
export class RsTupleVariant {
  name: string
  type: Stringable
  attributes: RsAttributes
  comment: RsDocComment

  constructor({ name, type, attributes, description }: RsTupleVariantArgs) {
    this.name = name
    this.type = type
    this.attributes = new RsAttributes(attributes)
    this.comment = new RsDocComment(description)
  }

  toString(): string {
    return `${this.comment}${this.attributes}${this.name}(${this.type}),`
  }
}
