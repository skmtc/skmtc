import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link ScalaOption}. */
export type ScalaOptionArgs = {
  type: Stringable
  /** Whether the value can be absent. */
  optional: boolean
}

/**
 * A type whose value can be absent: `Option[String]`, or `String` when it
 * cannot.
 *
 * Scala has no `null` in its own types. A value that can be absent is an
 * `Option`, and `None` is the absent value.
 */
export class ScalaOption {
  type: Stringable
  optional: boolean

  constructor({ type, optional }: ScalaOptionArgs) {
    this.type = type
    this.optional = optional
  }

  toString(): string {
    return this.optional ? `Option[${this.type}]` : `${this.type}`
  }
}
