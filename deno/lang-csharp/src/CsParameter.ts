import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link CsParameter}. */
export type CsParameterArgs = {
  /** The C# name, in camel case. */
  name: string
  type: Stringable
  /** The value of a parameter that the caller can leave out: `null`, `default`. */
  defaultValue: Maybe<Stringable>
}

/**
 * One parameter of a method or of a constructor: `long petId`,
 * `string? name = null`.
 *
 * C# takes a parameter with a default value only after each parameter
 * with none.
 */
export class CsParameter {
  name: string
  type: Stringable
  /** What follows the name: ` = null`. */
  defaultValue: Maybe<CsDefaultValue>

  constructor({ name, type, defaultValue }: CsParameterArgs) {
    this.name = name
    this.type = type
    this.defaultValue = defaultValue.map(value => new CsDefaultValue(value))
  }

  toString(): string {
    return `${this.type} ${this.name}${this.defaultValue}`
  }
}

/** The default of a parameter, after its name: ` = null`. */
class CsDefaultValue {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}
