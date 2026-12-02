import type { Modifiers } from '@skmtc/core/Modifiers'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link RsOption}. */
export type RsOptionArgs = {
  type: Stringable
  /** Whether a value must be there, and whether it can be `null`. */
  modifiers: Modifiers
}

/**
 * A type where it is used, with what its place says about absence:
 * `Option<String>` for a value that can be absent or `null`, and `String`
 * for one that is always there.
 *
 * Rust has one form for both kinds of absence. A value that is not
 * required and a value that is nullable are both an `Option`.
 */
export class RsOption {
  type: Stringable
  optional: boolean

  constructor({ type, modifiers }: RsOptionArgs) {
    this.type = type
    this.optional = !modifiers.required || modifiers.nullable === true
  }

  toString(): string {
    return this.optional ? `Option<${this.type}>` : `${this.type}`
  }
}

/** A list of values of one type: `Vec<String>`. */
export class RsVec {
  /** The type of one item. */
  item: Stringable

  constructor(item: Stringable) {
    this.item = item
  }

  toString(): string {
    return `Vec<${this.item}>`
  }
}

/**
 * A value on the heap: `Box<Node>`. A struct that holds itself has no
 * size, so the field that closes the cycle holds a box.
 */
export class RsBox {
  type: Stringable

  constructor(type: Stringable) {
    this.type = type
  }

  toString(): string {
    return `Box<${this.type}>`
  }
}

/** The type with no value: `()`. It is the result of a function that returns nothing. */
export class RsUnit {
  toString(): string {
    return '()'
  }
}
