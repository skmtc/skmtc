import { DefinitionBase } from '@skmtc/core/Definition'
import { toValueDescription } from '@skmtc/core/Documented'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Maybe } from '@skmtc/core/Nothing'
import type { GenerateContextType } from '@skmtc/core/generate'
import { RubyComment } from '@/src/RubyComment.ts'
import type { RubyIdentifier } from '@/src/RubyIdentifier.ts'

/** Constructor arguments for {@link RubyDefinition}. */
export type RubyDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: RubyIdentifier
  value: Value
  /** The comment above the declaration. With `nothing`, it is the `description` of the value. */
  description: Maybe<string>
}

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
 * carries it: see {@link toValueDescription}. A `description` argument comes
 * first.
 */
export class RubyDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: RubyIdentifier
  comment: RubyComment

  constructor({ context, identifier, value, description }: RubyDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.comment = new RubyComment(description.or(toValueDescription(value)))
  }

  override toString(): string {
    return `${this.comment}${this.identifier}${this.value}`
  }
}
