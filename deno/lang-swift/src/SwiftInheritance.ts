import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftList, type SwiftListItem } from '@/src/SwiftList.ts'

/**
 * What a type inherits from, as it follows the name of the type:
 * `: String, Codable, Sendable`. A raw type or a superclass comes first,
 * and the protocols after it. No type renders nothing.
 */
export class SwiftInheritance {
  types: SwiftList

  constructor(types: SwiftListItem<Stringable>[]) {
    this.types = SwiftList.toArguments(types)
  }

  toString(): string {
    return this.types.values.length === 0 ? '' : `: ${this.types}`
  }
}
