import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/**
 * What a type inherits from, as it follows the name of the type:
 * `: String, Codable, Sendable`. A raw type or a superclass comes first,
 * and the protocols after it. No type renders nothing.
 */
export class SwiftInheritance {
  types: List

  constructor(types: (Stringable | Maybe<Stringable>)[]) {
    this.types = new List(types)
  }

  toString(): string {
    return this.types.isNothing() ? '' : `: ${this.types}`
  }
}
