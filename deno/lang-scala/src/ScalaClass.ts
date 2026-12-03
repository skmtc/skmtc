import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaMembers } from '@/src/ScalaMembers.ts'
import { ScalaList, type ScalaListItem } from '@/src/ScalaList.ts'

/** Constructor arguments for {@link ScalaClass}. */
export type ScalaClassArgs = {
  /** The parameters of the constructor: `client: Client`. */
  parameters: ScalaListItem<Stringable>[]
  /** The members of the class: the `definitions` of its Index. */
  members: ScalaListItem<Stringable>[]
}

/**
 * What a class with members renders after its name: the parameters of its
 * constructor, and then each member.
 *
 * ```scala
 * (client: Client):
 *
 *   def getApiPets(): … = …
 * ```
 *
 * It is the value of a `class` definition that is an Index. It reads
 * `members` when it renders, so give it the array of the Index itself:
 * the members arrive after the constructor.
 */
export class ScalaClass {
  parameters: ScalaList
  members: ScalaMembers

  constructor({ parameters, members }: ScalaClassArgs) {
    this.parameters = ScalaList.toArguments(parameters)
    this.members = new ScalaMembers(members)
  }

  toString(): string {
    return `(${this.parameters}):

${this.members}`
  }
}
