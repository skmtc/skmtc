import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link SwiftOptional}. */
export type SwiftOptionalArgs = {
  type: Stringable
  /** Whether the value can be absent. */
  optional: boolean
}

/**
 * A type, or the optional of it: `String`, or `String?`.
 *
 * `nil` is the absent value of an optional. `Codable` reads a key that is
 * absent and a key that is `null` as `nil`, and leaves a `nil` value out
 * of what it writes.
 */
export class SwiftOptional {
  type: Stringable
  optional: boolean

  constructor({ type, optional }: SwiftOptionalArgs) {
    this.type = type
    this.optional = optional
  }

  toString(): string {
    return this.optional ? `${this.type}?` : `${this.type}`
  }
}
