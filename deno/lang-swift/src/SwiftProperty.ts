import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftAccess } from '@/src/SwiftAccess.ts'
import { SwiftComment } from '@/src/SwiftComment.ts'

/** Constructor arguments for {@link SwiftProperty}. */
export type SwiftPropertyArgs = {
  /** The name, as {@link import('@/src/SwiftName.ts').SwiftName.toMember} gives it. */
  name: string
  type: Stringable
  /** The documentation comment above the property, or `nothing` for a property with none. */
  description: Maybe<Stringable>
  /** Whether code outside the module can read the property. Defaults to `true`. */
  exported?: boolean
  /** Whether the property never changes after the initializer: `let`. Defaults to `false`. */
  constant?: boolean
}

/**
 * A stored property of a struct or a class, with its comment above it.
 *
 * ```swift
 * /// The id of the order.
 * public var id: String
 * ```
 *
 * A `constant` property is a `let`: `let client: APIClient`.
 */
export class SwiftProperty {
  comment: SwiftComment
  access: SwiftAccess
  name: string
  type: Stringable
  constant: boolean

  constructor({ name, type, description, exported, constant = false }: SwiftPropertyArgs) {
    this.comment = new SwiftComment(description)
    this.access = new SwiftAccess({ exported })
    this.name = name
    this.type = type
    this.constant = constant
  }

  toString(): string {
    return `${this.comment}${this.access}${this.constant ? 'let' : 'var'} ${this.name}: ${this.type}`
  }
}
