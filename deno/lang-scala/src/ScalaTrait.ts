import type { Stringable } from '@skmtc/core/dsl'
import { ScalaMembers } from '@/src/ScalaMembers.ts'
import type { ScalaListItem } from '@/src/ScalaList.ts'

/** Constructor arguments for {@link ScalaTrait}. */
export type ScalaTraitArgs = {
  /** The type that a class must have to extend the trait: `Client`. */
  selfType: string
  members: ScalaListItem<Stringable>[]
}

/**
 * What a trait with a self type renders after its name: the self type,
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
  selfType: string
  members: ScalaMembers

  constructor({ selfType, members }: ScalaTraitArgs) {
    this.selfType = selfType
    this.members = new ScalaMembers(members)
  }

  toString(): string {
    return `:
  this: ${this.selfType} =>

${this.members}`
  }
}
