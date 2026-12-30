import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'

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

  constructor(fields: (Stringable | Maybe<Stringable>)[]) {
    this.fields = new ScalaIndented(new List(fields, ',\n'))
  }

  toString(): string {
    return `(
${this.fields}
)`
  }
}
