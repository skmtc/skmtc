import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core'
import { PyAnnotation } from '@/src/PyAnnotation.ts'
import { PyDefaultValue } from '@/src/PyDefaultValue.ts'

/** Constructor arguments for {@link PyParameter}. */
export type PyParameterArgs = {
  /** The final name: already a Python identifier. */
  name: string
  /** The annotation. `self` has none: `nothing`. */
  type: Maybe<Stringable>
  /** The default value. A parameter with one is optional for the caller, and one with `nothing` is not. */
  defaultValue: Maybe<Stringable>
}

/**
 * One parameter of a function: `self`, `pet_id: str`, `limit: int | None = None`.
 */
export class PyParameter {
  name: string
  annotation: Maybe<PyAnnotation>
  defaultValue: Maybe<PyDefaultValue>

  constructor({ name, type, defaultValue }: PyParameterArgs) {
    this.name = name
    this.annotation = type.map(type => new PyAnnotation(type))
    this.defaultValue = defaultValue.map(value => new PyDefaultValue(value))
  }

  toString(): string {
    return `${this.name}${this.annotation}${this.defaultValue}`
  }
}
