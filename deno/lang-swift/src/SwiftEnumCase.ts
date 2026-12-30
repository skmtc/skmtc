import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link SwiftEnumCase}. */
export type SwiftEnumCaseArgs = {
  /** The name, as {@link import('@/src/SwiftName.ts').SwiftName.toMember} gives it. */
  name: string
  /** The raw value of the case, as a literal (`"in_progress"`), or `nothing` for a case with none. */
  rawValue: Maybe<Stringable>
  /** The type of the value that the case holds (`Cat`), or `nothing` for a case that holds none. */
  payload: Maybe<Stringable>
}

/**
 * One case of an enum: `case shipped`, `case inProgress = "in_progress"`
 * for a case with a raw value, or `case cat(Cat)` for a case that holds a
 * value.
 *
 * A case has a raw value or a payload, never both: Swift refuses an enum
 * with a raw type and a case that holds a value.
 */
export class SwiftEnumCase {
  name: string
  rawValue: Maybe<SwiftRawValue>
  payload: Maybe<SwiftPayload>

  constructor({ name, rawValue, payload }: SwiftEnumCaseArgs) {
    this.name = name
    this.rawValue = rawValue.map(value => new SwiftRawValue(value))
    this.payload = payload.map(type => new SwiftPayload(type))

    if (!this.rawValue.isNothing() && !this.payload.isNothing()) {
      throw new Error(
        `The case '${name}' has a raw value and a payload. Swift refuses an enum with a raw ` +
          `type and a case that holds a value: give the case one of the two.`
      )
    }
  }

  toString(): string {
    return `case ${this.name}${this.rawValue}${this.payload}`
  }
}

/** The raw value of a case, with the sign before it: ` = "in_progress"`. */
export class SwiftRawValue {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}

/** The type of the value that a case holds, as it follows the name of the case: `(Cat)`. */
export class SwiftPayload {
  type: Stringable

  constructor(type: Stringable) {
    this.type = type
  }

  toString(): string {
    return `(${this.type})`
  }
}
