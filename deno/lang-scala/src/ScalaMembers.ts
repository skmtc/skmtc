import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'
import { ScalaList, type ScalaListItem } from '@/src/ScalaList.ts'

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
  members: ScalaListItem<Stringable>[]

  constructor(members: ScalaListItem<Stringable>[]) {
    this.members = members
  }

  toString(): string {
    return `${new ScalaIndented(ScalaList.toParagraphs(this.members))}`
  }
}
