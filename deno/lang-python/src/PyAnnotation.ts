import type { Stringable } from '@skmtc/core'

/**
 * The type that follows a name: the `: str` of `pet_id: str`.
 *
 * A name with no annotation holds a `Nothing` in place of it, so the colon
 * is there only with its type.
 */
export class PyAnnotation {
  type: Stringable

  constructor(type: Stringable) {
    this.type = type
  }

  toString(): string {
    return `: ${this.type}`
  }
}
