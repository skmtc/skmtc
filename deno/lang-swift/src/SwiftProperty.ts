import type { Stringable } from '@skmtc/core/dsl'
import { SwiftAccess } from '@/src/SwiftAccess.ts'
import { SwiftComment } from '@/src/SwiftComment.ts'

/** Constructor arguments for {@link SwiftProperty}. */
export type SwiftPropertyArgs = {
  /** The name, as {@link import('@/src/SwiftName.ts').SwiftName.toMember} gives it. */
  name: string
  type: Stringable
  /** The documentation comment above the property. */
  description?: string
  /** Whether code outside the module can read the property. Defaults to `true`. */
  exported?: boolean
}

/**
 * A stored property of a struct or a class, with its comment above it.
 *
 * ```swift
 * /// The id of the order.
 * public var id: String
 * ```
 */
export class SwiftProperty {
  comment: SwiftComment
  access: SwiftAccess
  name: string
  type: Stringable

  constructor({ name, type, description, exported }: SwiftPropertyArgs) {
    this.comment = new SwiftComment(description)
    this.access = new SwiftAccess({ exported })
    this.name = name
    this.type = type
  }

  toString(): string {
    return `${this.comment}${this.access}var ${this.name}: ${this.type}`
  }
}
