import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link ScalaGeneric}. */
export type ScalaGenericArgs = {
  /** The name of the type: `List`, `Map`. */
  name: string
  /** The type arguments, in their order. */
  arguments: (Stringable | Maybe<Stringable>)[]
}

/** A type with type arguments: `List[Pet]`, `Map[String, Json]`. */
export class ScalaGeneric {
  name: string
  arguments: List

  constructor({ name, arguments: types }: ScalaGenericArgs) {
    this.name = name
    this.arguments = new List(types)
  }

  toString(): string {
    return `${this.name}[${this.arguments}]`
  }
}
