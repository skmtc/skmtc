import { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { GenerateContextType } from '@skmtc/core/generate'
import { type Maybe, nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaDoc } from '@/src/ScalaDoc.ts'
import type { ScalaIdentifier } from '@/src/ScalaIdentifier.ts'

/** Constructor arguments for {@link ScalaDefinition}. */
export type ScalaDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: ScalaIdentifier
  value: Value
  /** The comment above the declaration. With none, it is the `doc` of the value. */
  description: Maybe<Stringable>
}

/**
 * A value that has a comment above its declaration. Scala writes the
 * comment of a declaration above it, where the value cannot render it. A
 * value with a `doc` field gives it to its definition: a
 * {@link ScalaDoc}, which the definition renders with the file.
 */
export type ScalaDocumented = {
  doc: Stringable
}

/** Whether a definition's value carries the comment of its declaration. */
export const isScalaDocumented = (value: unknown): value is ScalaDocumented =>
  typeof value === 'object' && value !== null && 'doc' in value && typeof value.doc === 'object' &&
  value.doc !== null

/**
 * Scala's definition: the comment of the declaration, the head that the
 * identifier renders, and the value.
 *
 * ```scala
 * /** A pet in the store. *\/          the comment, from the value
 * final case class Pet(               the head, then the value
 *   id: Long
 * )
 * ```
 *
 * The engine passes no description for a projection, so the value
 * carries the comment: see {@link ScalaDocumented}. A `description`
 * argument comes first.
 */
export class ScalaDefinition<
  Value extends GeneratedValue = GeneratedValue,
> extends DefinitionBase<Value> {
  declare identifier: ScalaIdentifier
  doc: Stringable

  constructor({ context, identifier, value, description }: ScalaDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.doc = description
      .map((): Stringable => new ScalaDoc({ description }))
      .valueOrElse(() => isScalaDocumented(value) ? value.doc : new ScalaDoc({ description: nothing }))
  }

  override toString(): string {
    return `${this.doc}${this.identifier}${this.value}`
  }
}
