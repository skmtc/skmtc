import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link ErlangAssociation} and {@link ErlangExactAssociation}. */
export type ErlangAssociationArgs = {
  key: Stringable
  value: Stringable
}

/**
 * One key of a map with `=>`: `status => pending` in a map expression, and
 * a key that the map can have in a map type (`notes => binary()`).
 */
export class ErlangAssociation {
  key: Stringable
  value: Stringable

  constructor({ key, value }: ErlangAssociationArgs) {
    this.key = key
    this.value = value
  }

  toString(): string {
    return `${this.key} => ${this.value}`
  }
}

/**
 * One key of a map with `:=`: a key that the map must have in a map type
 * (`id := binary()`), and a key that a pattern reads.
 */
export class ErlangExactAssociation {
  key: Stringable
  value: Stringable

  constructor({ key, value }: ErlangAssociationArgs) {
    this.key = key
    this.value = value
  }

  toString(): string {
    return `${this.key} := ${this.value}`
  }
}
