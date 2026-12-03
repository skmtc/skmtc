import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link SwiftEnumCase}. */
export type SwiftEnumCaseArgs = {
  /** The name, as {@link import('@/src/SwiftName.ts').SwiftName.toMember} gives it. */
  name: string
  /** The raw value of the case, as a literal: `"in_progress"`. */
  rawValue?: Stringable
  /** The type of the value that the case holds: `Cat`. */
  payload?: Stringable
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
  rawValue: Stringable | undefined
  payload: Stringable | undefined

  constructor({ name, rawValue, payload }: SwiftEnumCaseArgs) {
    if (rawValue !== undefined && payload !== undefined) {
      throw new Error(
        `The case '${name}' has a raw value and a payload. Swift refuses an enum with a raw ` +
          `type and a case that holds a value: give the case one of the two.`
      )
    }

    this.name = name
    this.rawValue = rawValue
    this.payload = payload
  }

  toString(): string {
    if (this.payload !== undefined) {
      return `case ${this.name}(${this.payload})`
    }

    return this.rawValue === undefined
      ? `case ${this.name}`
      : `case ${this.name} = ${this.rawValue}`
  }
}
