import { DefinitionBase } from '@skmtc/core/dsl'
import type { GeneratedValue } from '@skmtc/core/dsl'
import type { GenerateContextType } from '@skmtc/core/generate'
import { PhpDocBlock } from '@/src/PhpDocBlock.ts'
import type { PhpIdentifier } from '@/src/PhpIdentifier.ts'

/** Constructor arguments for {@link PhpDefinition}. */
export type PhpDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: PhpIdentifier
  value: Value
  /** The doc comment above the declaration. With none, it is the `description` of the value. */
  description?: string
}

/**
 * A value that has a doc comment above its declaration. PHP writes the
 * description of a declaration above it, where the value cannot render it.
 * A value with a `description` field gives it to its definition.
 */
export type PhpDocumented = {
  description: string | undefined
}

/** Whether a definition's value carries a description for its declaration. */
export const isPhpDocumented = (value: unknown): value is PhpDocumented =>
  typeof value === 'object' && value !== null && 'description' in value &&
  (typeof value.description === 'string' || value.description === undefined)

/**
 * PHP's definition: the doc comment of the declaration, the head that the
 * identifier renders, and the value.
 *
 * ```php
 * /**
 *  * An order.                                     the comment, from the value
 *  *\/
 * final readonly class Order implements JsonSerializable    the head, then the value
 * {
 *     …
 * }
 * ```
 *
 * The engine passes no description for a projection, so the value
 * carries it: see {@link PhpDocumented}. A `description` argument comes
 * first.
 */
export class PhpDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: PhpIdentifier
  doc: PhpDocBlock

  constructor({ context, identifier, value, description }: PhpDefinitionArgs<Value>) {
    super({ context, identifier, value })

    const valueDescription = isPhpDocumented(value) ? value.description : undefined

    this.doc = new PhpDocBlock({ description: description ?? valueDescription })
  }

  override toString(): string {
    return `${this.doc}${this.identifier}${this.value}`
  }
}
