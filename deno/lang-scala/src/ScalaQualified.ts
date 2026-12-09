import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link ScalaQualified}. */
export type ScalaQualifiedArgs = {
  /** What holds the name: the companion of a class (`Pet`), or a longer path. */
  qualifier: Stringable
  name: string
}

/**
 * A name that is a member of an object, as code outside the object writes
 * it: `Pet.Cat`, a case of an enum.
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
