import type { Stringable } from '@skmtc/core/Stringable'

/** The type of an array: `[Pet]`. */
export class SwiftArrayType {
  items: Stringable

  constructor(items: Stringable) {
    this.items = items
  }

  toString(): string {
    return `[${this.items}]`
  }
}
