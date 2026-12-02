import { DefinitionBase } from '@skmtc/core/dsl'
import type { GeneratedValue } from '@skmtc/core/dsl'
import type { GenerateContextType } from '@skmtc/core/generate'
import { ScalaDoc } from '@/src/ScalaDoc.ts'
import type { ScalaIdentifier } from '@/src/ScalaIdentifier.ts'

/** Constructor arguments for {@link ScalaDefinition}. */
export type ScalaDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: ScalaIdentifier
  value: Value
  /** The comment above the declaration. With none, it is the `description` of the value. */
  description?: string
}

/**
 * A value that has a comment above its declaration. Scala writes the
 * description of a declaration above it, where the value cannot render
 * it. A value with a `description` field gives it to its definition.
 */
export type ScalaDocumented = {
  description: string | undefined
}

/** Whether a definition's value carries a description for its declaration. */
export const isScalaDocumented = (value: unknown): value is ScalaDocumented =>
  typeof value === 'object' && value !== null && 'description' in value &&
  (typeof value.description === 'string' || value.description === undefined)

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
 * carries it: see {@link ScalaDocumented}. A `description` argument comes
 * first.
 */
export class ScalaDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: ScalaIdentifier
  doc: ScalaDoc

  constructor({ context, identifier, value, description }: ScalaDefinitionArgs<Value>) {
    super({ context, identifier, value })

    const valueDescription = isScalaDocumented(value) ? value.description : undefined

    this.doc = new ScalaDoc(description ?? valueDescription)
  }

  override toString(): string {
    return `${this.doc}${this.identifier}${this.value}`
  }
}
