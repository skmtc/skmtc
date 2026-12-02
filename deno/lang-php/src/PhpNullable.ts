import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link PhpNullable}. */
export type PhpNullableArgs = {
  type: Stringable
  /** Whether `null` is a value of the type. */
  nullable: boolean
  /**
   * Whether `null` is written as a member of a union (`list<Pet>|null`).
   * Defaults to `false`: the short form (`?Pet`).
   */
  union?: boolean
}

/**
 * A type that can be `null`: `?Pet`, or `list<Pet>|null`.
 *
 * PHP has no absent value of its own. A property that the document does
 * not require, and a value that can be `null`, are both `null` in PHP.
 *
 * PHP refuses the short form on `mixed` and `null`, which hold `null`
 * already, and on a union of types. Do not wrap those in this class with
 * the short form.
 */
export class PhpNullable {
  type: Stringable
  nullable: boolean
  union: boolean

  constructor({ type, nullable, union = false }: PhpNullableArgs) {
    this.type = type
    this.nullable = nullable
    this.union = union
  }

  toString(): string {
    if (!this.nullable) {
      return `${this.type}`
    }

    return this.union ? `${this.type}|null` : `?${this.type}`
  }
}
