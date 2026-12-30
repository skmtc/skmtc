import { DefinitionBase } from '@skmtc/core/Definition'
import { toValueDescription } from '@skmtc/core/Documented'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaDoc } from '@/src/ScalaDoc.ts'
import type { ScalaIdentifier } from '@/src/ScalaIdentifier.ts'

/** Constructor arguments for {@link ScalaDefinition}. */
export type ScalaDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: ScalaIdentifier
  value: Value
  /** The comment above the declaration. With `nothing`, it is the `description` of the value. */
  description: Maybe<Stringable>
}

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
 * carries it: see {@link toValueDescription}. A `description` argument
 * comes first.
 */
export class ScalaDefinition<
  Value extends GeneratedValue = GeneratedValue,
> extends DefinitionBase<Value> {
  declare identifier: ScalaIdentifier
  doc: ScalaDoc

  constructor({ context, identifier, value, description }: ScalaDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.doc = new ScalaDoc(description.or(toValueDescription(value)))
  }

  override toString(): string {
    return `${this.doc}${this.identifier}${this.value}`
  }
}
