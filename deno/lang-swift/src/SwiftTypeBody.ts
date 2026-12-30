import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftBlock } from '@/src/SwiftBlock.ts'
import { SwiftInheritance } from '@/src/SwiftInheritance.ts'

/** Constructor arguments for {@link SwiftTypeBody}. */
export type SwiftTypeBodyArgs = {
  /** What the type inherits from: a raw type or a superclass, then protocols. */
  inherits?: (Stringable | Maybe<Stringable>)[]
  /** The members of the type, with a blank line between them. */
  members: (Stringable | Maybe<Stringable>)[]
}

/**
 * All of a struct, an enum, a class or a protocol that follows its name:
 * what it inherits from, and its members in braces.
 *
 * ```swift
 * : Codable, Hashable, Sendable {
 *     public var id: String
 *
 *     public init(id: String) { … }
 * }
 * ```
 *
 * It is the value of a definition whose identifier is one of those four
 * kinds. It reads its members when it renders.
 */
export class SwiftTypeBody {
  inheritance: SwiftInheritance
  block: SwiftBlock

  constructor({ inherits = [], members }: SwiftTypeBodyArgs) {
    this.inheritance = new SwiftInheritance(inherits)
    this.block = new SwiftBlock(members, { separator: '\n\n' })
  }

  toString(): string {
    return `${this.inheritance} ${this.block}`
  }
}
