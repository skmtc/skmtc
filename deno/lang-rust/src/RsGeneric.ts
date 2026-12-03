import type { Stringable } from '@skmtc/core/Stringable'
import { RsList, type RsListItem } from '@/src/RsList.ts'

/** Constructor arguments for {@link RsGeneric}. */
export type RsGenericArgs = {
  /** The type that takes the arguments: `Option`, `Vec`, `HashMap`. */
  name: string
  arguments: RsListItem<Stringable>[]
}

/**
 * A type with its type arguments: `Option<String>`, `Vec<Pet>`,
 * `HashMap<String, i64>`.
 */
export class RsGeneric {
  name: string
  arguments: RsList

  constructor({ name, arguments: items }: RsGenericArgs) {
    this.name = name
    this.arguments = RsList.toArguments(items)
  }

  toString(): string {
    return `${this.name}<${this.arguments}>`
  }
}
