import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'
import { ScalaList, type ScalaListItem } from '@/src/ScalaList.ts'

/** Constructor arguments for {@link ScalaEnum}. */
export type ScalaEnumArgs = {
  /** The parameters that each case gives a value for: `val value: String`. */
  parameters: ScalaListItem<Stringable>[]
  cases: ScalaListItem<Stringable>[]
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
  parameters: ScalaList
  cases: ScalaIndented

  constructor({ parameters, cases }: ScalaEnumArgs) {
    this.parameters = ScalaList.toArguments(parameters)
    this.cases = new ScalaIndented(ScalaList.toLines(cases))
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
  arguments: ScalaListItem<Stringable>[]
}

/** One case of a {@link ScalaEnum}: `case Sold extends PetStatus("sold")`. */
export class ScalaEnumCase {
  name: string
  parent: string
  arguments: ScalaList

  constructor({ name, parent, arguments: values }: ScalaEnumCaseArgs) {
    this.name = name
    this.parent = parent
    this.arguments = ScalaList.toArguments(values)
  }

  toString(): string {
    return `case ${this.name} extends ${this.parent}(${this.arguments})`
  }
}
