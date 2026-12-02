import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link SwiftParameter}. */
export type SwiftParameterArgs = {
  /** The name, as {@link import('@/src/SwiftName.ts').SwiftName.toMember} gives it. */
  name: string
  /** The type as it is written, with its question mark when the value can be absent. */
  type: Stringable
  /** Whether the caller can leave the parameter out. Defaults to `false`. */
  optional?: boolean
}

/**
 * A parameter of an initializer or a function: `id: String`, or
 * `notes: String? = nil`.
 *
 * A parameter that is `optional` has the default `nil`, so a caller names
 * only the values that it has.
 */
export class SwiftParameter {
  name: string
  type: Stringable
  optional: boolean

  constructor({ name, type, optional = false }: SwiftParameterArgs) {
    this.name = name
    this.type = type
    this.optional = optional
  }

  toString(): string {
    return this.optional ? `${this.name}: ${this.type} = nil` : `${this.name}: ${this.type}`
  }
}
