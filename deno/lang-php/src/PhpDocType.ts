import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/**
 * The type of a JSON array in a doc comment: `list<OrderItem>`. PHP says
 * `array` and no more. PHPStan, Psalm and an editor read the doc type.
 */
export class PhpDocList {
  items: Stringable

  constructor(items: Stringable) {
    this.items = items
  }

  toString(): string {
    return `list<${this.items}>`
  }
}

/**
 * The type of a JSON object with any keys in a doc comment:
 * `array<string, int>`. With `nothing` for the type of the values it is
 * `array<string, mixed>`.
 */
export class PhpDocMap {
  values: Stringable

  constructor(values: Maybe<Stringable>) {
    this.values = values.valueOr('mixed')
  }

  toString(): string {
    return `array<string, ${this.values}>`
  }
}
