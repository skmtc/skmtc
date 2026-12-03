import type { Stringable } from '@skmtc/core/Stringable'

/** The type of a dictionary with string keys: `[String: Pet]`. */
export class SwiftDictionaryType {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return `[String: ${this.value}]`
  }
}
