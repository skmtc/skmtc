import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaMembers } from '@/src/ScalaMembers.ts'
import { ScalaList, type ScalaListItem } from '@/src/ScalaList.ts'

/** Constructor arguments for {@link ScalaTrait}. */
export type ScalaTraitArgs = {
  /** The type that a class must have to extend the trait: `Client`. */
  selfType?: string
  members: ScalaListItem<Stringable>[]
}

/**
 * What a trait renders after its name: its self type, when it has one,
 * and then each member.
 *
 * ```scala
 * :
 *   this: Client =>
 *
 *   lazy val pets: PetsService = PetsService(this)
 * ```
 *
 * A member reads `this` as the self type. It reads `members` when it
 * renders, so the array can grow after the constructor.
 */
export class ScalaTrait {
  selfType: ScalaSelfType | undefined
  members: ScalaMembers

  constructor({ selfType, members }: ScalaTraitArgs) {
    this.selfType = selfType === undefined ? undefined : new ScalaSelfType(selfType)
    this.members = new ScalaMembers(members)
  }

  toString(): string {
    return `:
${ScalaList.toParagraphs([this.selfType, this.members])}`
  }
}

/** The self type of a trait, as the first line of its body: `this: Client =>`. */
class ScalaSelfType {
  type: string

  constructor(type: string) {
    this.type = type
  }

  toString(): string {
    return `  this: ${this.type} =>`
  }
}
