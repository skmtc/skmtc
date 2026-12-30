import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/** Constructor arguments for {@link RsAttribute}. */
export type RsAttributeArgs = {
  /** The name of the attribute: `derive`, `serde`. */
  name: string
  /** What is in its brackets. A `Nothing` is an absent item. */
  arguments: (Stringable | Maybe<Stringable>)[]
}

/**
 * An attribute above a declaration, a field or a variant, with a line
 * break after it.
 *
 * ```rust
 * #[derive(Debug, Clone)]
 * #[serde(rename = "shipTo", skip_serializing_if = "Option::is_none")]
 * ```
 *
 * An attribute with no arguments renders nothing, so a field that needs
 * no `serde` option has no empty `#[serde()]` above it.
 */
export class RsAttribute {
  name: string
  arguments: List

  constructor({ name, arguments: items }: RsAttributeArgs) {
    this.name = name
    this.arguments = new List(items)
  }

  toString(): string {
    return this.arguments.isNothing() ? '' : `#[${this.name}(${this.arguments})]\n`
  }
}

/** Constructor arguments for {@link RsNameValue}. */
export type RsNameValueArgs = {
  name: string
  /** The value, as it is in the document. It is written as a string literal. */
  value: string
}

/**
 * An argument of an attribute that has a value: `rename = "shipTo"`.
 */
export class RsNameValue {
  name: string
  value: string

  constructor({ name, value }: RsNameValueArgs) {
    this.name = name
    this.value = value
  }

  toString(): string {
    return `${this.name} = ${toStringLiteral(this.value)}`
  }
}

/**
 * The attributes of one item, each on its own line, in the order given.
 * With no attribute it renders nothing.
 */
export class RsAttributes {
  attributes: List

  constructor(attributes: (Stringable | Maybe<Stringable>)[] = []) {
    this.attributes = new List(attributes, '')
  }

  toString(): string {
    return `${this.attributes}`
  }
}
