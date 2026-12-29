import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link BloodTraitImpl}. */
export type BloodTraitImplArgs = {
  /** The trait, by its path: `std.Json`. */
  trait: string
  /** The functions of the trait, in their braces. */
  body: Stringable
}

/**
 * A trait that a declared type implements by hand. A value gives it to its
 * definition in the field `implementations`. The definition knows the name
 * of the type, and writes `impl std.Json for Decoration { … }`.
 */
export class BloodTraitImpl {
  trait: string
  body: Stringable

  constructor({ trait, body }: BloodTraitImplArgs) {
    this.trait = trait
    this.body = body
  }

  /** The head of the block up to the type, which the definition writes. */
  toString(): string {
    return `impl ${this.trait}`
  }
}
