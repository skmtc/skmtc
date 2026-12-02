import type { Stringable } from '@skmtc/core/Stringable'

/** The statement that ends a method with a value: `return $this->id;`. */
export class PhpReturn {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return `return ${this.value};`
  }
}
