import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'
import { ScalaList, type ScalaListItem } from '@/src/ScalaList.ts'

/**
 * The fields of a case class: what follows the name in
 * `final case class Pet( … )`. A field is a
 * {@link import('@/src/ScalaParameter.ts').ScalaParameter}.
 *
 * ```scala
 * (
 *   id: Long,
 *   name: Option[String] = None
 * )
 * ```
 *
 * The compiler refuses a case class with more than 254 fields.
 */
export class ScalaCaseClass {
  fields: ScalaIndented

  constructor(fields: ScalaListItem<Stringable>[]) {
    this.fields = new ScalaIndented(ScalaList.toParameters(fields))
  }

  toString(): string {
    return `(
${this.fields}
)`
  }
}
