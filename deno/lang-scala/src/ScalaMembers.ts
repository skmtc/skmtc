import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'

/**
 * The members of a class or a trait: one level deeper, with a blank line
 * between them.
 *
 * ```scala
 *   def getApiPets(): … = …
 *
 *   def createApiPets( … ): … = …
 * ```
 *
 * It reads its members when it renders, so a list that grows after the
 * constructor (the `definitions` of an Index) is complete in the output.
 */
export class ScalaMembers {
  lines: ScalaIndented

  constructor(members: (Stringable | Maybe<Stringable>)[]) {
    this.lines = new ScalaIndented(new List(members, '\n\n'))
  }

  toString(): string {
    return `${this.lines}`
  }
}
