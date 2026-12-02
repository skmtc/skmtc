import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaList, type ScalaListItem } from '@/src/ScalaList.ts'

/** Constructor arguments for {@link ScalaGeneric}. */
export type ScalaGenericArgs = {
  /** The name of the type: `List`, `Map`. */
  name: string
  /** The type arguments, in their order. */
  arguments: ScalaListItem<Stringable>[]
}

/** A type with type arguments: `List[Pet]`, `Map[String, Json]`. */
export class ScalaGeneric {
  name: string
  arguments: ScalaList

  constructor({ name, arguments: types }: ScalaGenericArgs) {
    this.name = name
    this.arguments = ScalaList.toArguments(types)
  }

  toString(): string {
    return `${this.name}[${this.arguments}]`
  }
}
