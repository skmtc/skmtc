import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'

/** Constructor arguments for {@link ScalaEnum}. */
export type ScalaEnumArgs = {
  /** The parameters that each case gives a value for: `val value: String`. */
  parameters: (Stringable | Maybe<Stringable>)[]
  cases: (Stringable | Maybe<Stringable>)[]
}

/**
 * An enum with parameters: what follows the name in `enum PetStatus … `.
 *
 * ```scala
 * (val value: String):
 *   case Available extends PetStatus("available")
 *   case Sold extends PetStatus("sold")
 * ```
 */
export class ScalaEnum {
  parameters: List
  cases: ScalaIndented

  constructor({ parameters, cases }: ScalaEnumArgs) {
    this.parameters = new List(parameters)
    this.cases = new ScalaIndented(new List(cases, '\n'))
  }

  toString(): string {
    return `(${this.parameters}):
${this.cases}`
  }
}

/** Constructor arguments for {@link ScalaEnumCase}. */
export type ScalaEnumCaseArgs = {
  name: string
  /** The name of the enum that the case belongs to. */
  parent: string
  /** The value of each parameter of the enum. */
  arguments: (Stringable | Maybe<Stringable>)[]
}

/** One case of a {@link ScalaEnum}: `case Sold extends PetStatus("sold")`. */
export class ScalaEnumCase {
  name: string
  parent: string
  arguments: List

  constructor({ name, parent, arguments: values }: ScalaEnumCaseArgs) {
    this.name = name
    this.parent = parent
    this.arguments = new List(values)
  }

  toString(): string {
    return `case ${this.name} extends ${this.parent}(${this.arguments})`
  }
}
