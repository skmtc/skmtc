import type { Stringable } from '@skmtc/core/Stringable'

/** A list: `Vec<Cake>`. */
export class BloodVec {
  item: Stringable

  constructor(item: Stringable) {
    this.item = item
  }

  toString(): string {
    return `Vec<${this.item}>`
  }
}

/** A map with string keys: `Map<str, i64>`. */
export class BloodMap {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return `Map<str, ${this.value}>`
  }
}

/** A value that can be absent: `Option<str>`. */
export class BloodOption {
  type: Stringable

  constructor(type: Stringable) {
    this.type = type
  }

  toString(): string {
    return `Option<${this.type}>`
  }
}
