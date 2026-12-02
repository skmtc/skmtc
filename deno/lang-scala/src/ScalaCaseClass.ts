import type { Stringable } from '@skmtc/core/dsl'
import { ScalaDoc } from '@/src/ScalaDoc.ts'
import { ScalaIndented } from '@/src/ScalaIndented.ts'
import { ScalaList, type ScalaListItem } from '@/src/ScalaList.ts'

/**
 * The fields of a case class: what follows the name in
 * `final case class Pet( … )`.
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

/** Constructor arguments for {@link ScalaField}. */
export type ScalaFieldArgs = {
  /** The Scala name: {@link import('@/src/ScalaName.ts').ScalaName.toTerm}. */
  name: string
  type: Stringable
  /** The value of the field when the caller gives none: `None`. */
  defaultValue?: Stringable
  description?: string
}

/**
 * One field of a case class, with its comment above it:
 *
 * ```scala
 * /** The name of the pet. *\/
 * name: Option[String] = None
 * ```
 */
export class ScalaField {
  name: string
  type: Stringable
  defaultValue: Stringable | undefined
  doc: ScalaDoc

  constructor({ name, type, defaultValue, description }: ScalaFieldArgs) {
    this.name = name
    this.type = type
    this.defaultValue = defaultValue
    this.doc = new ScalaDoc(description)
  }

  toString(): string {
    const defaultValue = this.defaultValue === undefined ? '' : ` = ${this.defaultValue}`

    return `${this.doc}${this.name}: ${this.type}${defaultValue}`
  }
}
