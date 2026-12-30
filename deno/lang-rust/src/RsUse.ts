import { List } from '@skmtc/core/List'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link RsUse}. */
export type RsUseArgs = {
  /** The path of the module that has the names: `serde`, `super::order`. */
  path: Stringable
  names: string[]
  /** Whether the names are public from this file too: `pub use`. */
  exported?: boolean
}

/**
 * One `use` declaration: `use serde::{Deserialize, Serialize};`, or
 * `pub use order::Order;`.
 */
export class RsUse {
  path: Stringable
  names: RsUseNames
  exported: boolean

  constructor({ path, names, exported = false }: RsUseArgs) {
    this.path = path
    this.names = new RsUseNames(names)
    this.exported = exported
  }

  toString(): string {
    return `${this.exported ? 'pub ' : ''}use ${this.path}::${this.names};`
  }
}

/**
 * The names of one `use` declaration: `Serialize` for one name, and
 * `{Deserialize, Serialize}` for more. Each name is there once, and the
 * names are sorted, so the bytes do not depend on the order of
 * registration.
 */
export class RsUseNames {
  names: string[]
  list: List<string>

  constructor(names: string[]) {
    this.names = Array.from(new Set(names)).toSorted()
    this.list = new List(this.names)
  }

  toString(): string {
    return this.names.length === 1 ? this.names[0] : `{${this.list}}`
  }
}
