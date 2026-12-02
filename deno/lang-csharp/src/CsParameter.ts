import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link CsParameter}. */
export type CsParameterArgs = {
  /** The C# name, in camel case. */
  name: string
  type: Stringable
  /** The value of a parameter that the caller can leave out: `null`, `default`. */
  defaultValue?: Stringable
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
  defaultValue: Stringable | undefined

  constructor({ name, type, defaultValue }: CsParameterArgs) {
    this.name = name
    this.type = type
    this.defaultValue = defaultValue
  }

  toString(): string {
    return this.defaultValue === undefined
      ? `${this.type} ${this.name}`
      : `${this.type} ${this.name} = ${this.defaultValue}`
  }
}
