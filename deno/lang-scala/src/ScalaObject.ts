import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'
import { ScalaList, type ScalaListItem } from '@/src/ScalaList.ts'

/** Constructor arguments for {@link ScalaObject}. */
export type ScalaObjectArgs = {
  name: string
  members: ScalaListItem<Stringable>[]
}

/**
 * An object, with a blank line between its members. An object with the
 * name of a class in the same file is the companion of the class: the
 * compiler looks there for the `given` values of the class.
 *
 * ```scala
 * object Pet:
 *   given Encoder[Pet] = …
 *
 *   given Decoder[Pet] = …
 * ```
 */
export class ScalaObject {
  name: string
  members: ScalaIndented

  constructor({ name, members }: ScalaObjectArgs) {
    this.name = name
    this.members = new ScalaIndented(ScalaList.toParagraphs(members))
  }

  toString(): string {
    return `object ${this.name}:
${this.members}`
  }
}
