import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link RsGeneric}. */
export type RsGenericArgs = {
  /** The type that takes the arguments: `Option`, `Vec`, `HashMap`. */
  name: string
  arguments: (Stringable | Maybe<Stringable>)[]
}

/**
 * A type with its type arguments: `Option<String>`, `Vec<Pet>`,
 * `HashMap<String, i64>`.
 */
export class RsGeneric {
  name: string
  arguments: List

  constructor({ name, arguments: items }: RsGenericArgs) {
    this.name = name
    this.arguments = new List(items)
  }

  toString(): string {
    return `${this.name}<${this.arguments}>`
  }
}
