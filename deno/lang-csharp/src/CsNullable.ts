import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link CsNullable}. */
export type CsNullableArgs = {
  type: Stringable
  /** Whether `null` is a value of the type. */
  nullable: boolean
}

/**
 * A type, or the type that has `null` as a value too: `string`, `string?`.
 *
 * Every C# type takes the mark. On a class it is a note for the compiler,
 * which then warns where code reads the value with no test for `null`. On
 * a struct (`long`, `DateTimeOffset`) it makes `Nullable<T>`.
 *
 * Generated files start with `#nullable enable`, so a type with no mark
 * never holds `null`.
 */
export class CsNullable {
  type: Stringable
  nullable: boolean

  constructor({ type, nullable }: CsNullableArgs) {
    this.type = type
    this.nullable = nullable
  }

  toString(): string {
    return this.nullable ? `${this.type}?` : `${this.type}`
  }
}
