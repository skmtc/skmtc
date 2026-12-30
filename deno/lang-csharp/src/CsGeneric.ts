import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link CsGeneric}. */
export type CsGenericArgs = {
  /** The name of the generic type: `IReadOnlyList`. */
  name: string
  arguments: (Stringable | Maybe<Stringable>)[]
}

/** A generic type with its type arguments: `IReadOnlyDictionary<string, Pet>`. */
export class CsGeneric {
  name: string
  arguments: List

  constructor({ name, arguments: values }: CsGenericArgs) {
    this.name = name
    this.arguments = new List(values)
  }

  toString(): string {
    return `${this.name}<${this.arguments}>`
  }
}
