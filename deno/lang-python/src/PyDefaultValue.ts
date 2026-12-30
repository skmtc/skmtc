import type { Stringable } from '@skmtc/core'

/**
 * The default value of a parameter: the ` = None` of `limit: int | None = None`.
 *
 * A parameter with no default holds a `Nothing` in place of it.
 */
export class PyDefaultValue {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}
