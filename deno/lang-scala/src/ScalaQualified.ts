import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link ScalaQualified}. */
export type ScalaQualifiedArgs = {
  /** What holds the name: the companion of a class (`Order`), or a longer path. */
  qualifier: Stringable
  name: string
}

/**
 * A name that is a member of an object, as code outside the object writes
 * it: `Order.ShipTo`.
 *
 * A class that is declared in the companion of another class has a name
 * that no class of the package can have, so it never clashes with one.
 */
export class ScalaQualified {
  qualifier: Stringable
  name: string

  constructor({ qualifier, name }: ScalaQualifiedArgs) {
    this.qualifier = qualifier
    this.name = name
  }

  toString(): string {
    return `${this.qualifier}.${this.name}`
  }
}
