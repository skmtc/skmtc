import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftAccess } from '@/src/SwiftAccess.ts'
import { SwiftComment } from '@/src/SwiftComment.ts'

/** Constructor arguments for {@link SwiftComputedProperty}. */
export type SwiftComputedPropertyArgs = {
  /** The name, as {@link import('@/src/SwiftName.ts').SwiftName.toMember} gives it. */
  name: string
  type: Stringable
  /** The expression that gives the value on each read. */
  value: Stringable
  /** The documentation comment above the property, or `nothing` for a property with none. */
  description: Maybe<Stringable>
  /** Whether code outside the module can read the property. Defaults to `true`. */
  exported?: boolean
}

/**
 * A property with no storage: its value is an expression that runs on
 * each read.
 *
 * ```swift
 * /// Everything about your pets.
 * public var pets: PetsService { PetsService(client: self) }
 * ```
 */
export class SwiftComputedProperty {
  comment: SwiftComment
  access: SwiftAccess
  name: string
  type: Stringable
  value: Stringable

  constructor({ name, type, value, description, exported }: SwiftComputedPropertyArgs) {
    this.comment = new SwiftComment(description)
    this.access = new SwiftAccess({ exported })
    this.name = name
    this.type = type
    this.value = value
  }

  toString(): string {
    return `${this.comment}${this.access}var ${this.name}: ${this.type} { ${this.value} }`
  }
}
