import type { Stringable } from '@skmtc/core/Stringable'
import { CsList, type CsListItem } from '@/src/CsList.ts'

/** Constructor arguments for {@link CsGeneric}. */
export type CsGenericArgs = {
  /** The name of the generic type: `IReadOnlyList`. */
  name: string
  arguments: CsListItem<Stringable>[]
}

/** A generic type with its type arguments: `IReadOnlyDictionary<string, Pet>`. */
export class CsGeneric {
  name: string
  arguments: CsList

  constructor({ name, arguments: values }: CsGenericArgs) {
    this.name = name
    this.arguments = CsList.toArguments(values)
  }

  toString(): string {
    return `${this.name}<${this.arguments}>`
  }
}
