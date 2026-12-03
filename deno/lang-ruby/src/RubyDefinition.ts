import { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { RubyComment } from '@/src/RubyComment.ts'
import type { RubyIdentifier } from '@/src/RubyIdentifier.ts'

/** Constructor arguments for {@link RubyDefinition}. */
export type RubyDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: RubyIdentifier
  value: Value
  /** The comment above the declaration. With none, it is the `description` of the value. */
  description?: string
}

/**
 * A value that has a comment above its declaration. Ruby writes the
 * description of a declaration above it, where the value cannot render
 * it. A value with a `description` field gives it to its definition.
 *
 * The description is a string, or a producer that renders the comment: the
 * description of a method with its YARD tags. The definition renders it
 * with the file, not when it is made.
 */
export type RubyDocumented = {
  description: Stringable | undefined
}

/** Whether a definition's value carries a description for its declaration. */
export const isRubyDocumented = (value: unknown): value is RubyDocumented =>
  typeof value === 'object' && value !== null && 'description' in value &&
  (typeof value.description === 'string' ||
    typeof value.description === 'object' ||
    value.description === undefined)

/**
 * Ruby's definition: the comment of the declaration, the head that the
 * identifier renders, and the value.
 *
 * ```ruby
 * # A pet in the store.                 the comment, from the value
 * Pet = Data.define(:id, :name)         the head, then the value
 * ```
 *
 * The engine passes no description for a projection, so the value
 * carries it: see {@link RubyDocumented}. A `description` argument comes
 * first.
 */
export class RubyDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: RubyIdentifier
  comment: RubyComment

  constructor({ context, identifier, value, description }: RubyDefinitionArgs<Value>) {
    super({ context, identifier, value })

    const valueDescription = isRubyDocumented(value) ? value.description : undefined

    this.comment = new RubyComment(description ?? valueDescription)
  }

  override toString(): string {
    return `${this.comment}${this.identifier}${this.value}`
  }
}
