import type { Stringable } from '@skmtc/core'

/** Constructor arguments for {@link PyParameter}. */
export type PyParameterArgs = {
  /** The final name: already a Python identifier. */
  name: string
  /** The annotation. `self` has none. */
  type?: Stringable
  /** The default value. A parameter with one is optional for the caller. */
  defaultValue?: Stringable
}

/**
 * One parameter of a function: `self`, `pet_id: str`, `limit: int | None = None`.
 */
export class PyParameter {
  name: string
  type: Stringable | undefined
  defaultValue: Stringable | undefined

  constructor({ name, type, defaultValue }: PyParameterArgs) {
    this.name = name
    this.type = type
    this.defaultValue = defaultValue
  }

  toString(): string {
    const annotation = this.type === undefined ? '' : `: ${this.type}`
    const defaultValue = this.defaultValue === undefined ? '' : ` = ${this.defaultValue}`

    return `${this.name}${annotation}${defaultValue}`
  }
}
