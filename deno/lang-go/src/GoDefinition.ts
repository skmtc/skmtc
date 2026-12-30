import { DefinitionBase } from '@skmtc/core/Definition'
import { toValueDescription } from '@skmtc/core/Documented'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Maybe } from '@skmtc/core/Nothing'
import { GoComment } from '@/src/GoComment.ts'
import type { GoIdentifier } from '@/src/GoIdentifier.ts'

/** Constructor arguments for {@link GoDefinition}. */
export type GoDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: GoIdentifier
  value: Value
  /** The comment above the declaration. With `nothing`, it is the `description` of the value. */
  description: Maybe<string>
}

/**
 * Go's definition: the comment of the declaration, the head that the
 * identifier renders, and the value.
 *
 * ```go
 * // A pet in the store.              the comment, from the value
 * type Pet struct {                   the head, then the value
 * 	ID int64 `json:"id"`
 * }
 * ```
 *
 * The engine passes no description for a projection, so the value
 * carries it: see {@link toValueDescription}. A `description` argument comes
 * first.
 */
export class GoDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: GoIdentifier
  comment: GoComment

  constructor({ context, identifier, value, description }: GoDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.comment = new GoComment(description.or(toValueDescription(value)))
  }

  override toString(): string {
    return `${this.comment}${this.identifier}${this.value}`
  }
}
