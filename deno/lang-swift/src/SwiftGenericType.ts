import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link SwiftGenericType}. */
export type SwiftGenericTypeArgs = {
  /** The generic type: `Indirect`. */
  name: string
  /** The type that it holds. */
  argument: Stringable
}

/** A generic type with its one argument: `Indirect<Category>`. */
export class SwiftGenericType {
  name: string
  argument: Stringable

  constructor({ name, argument }: SwiftGenericTypeArgs) {
    this.name = name
    this.argument = argument
  }

  toString(): string {
    return `${this.name}<${this.argument}>`
  }
}
