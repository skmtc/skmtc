import { DefinitionBase } from '@skmtc/core'
import type { GeneratedValue, GenerateContextType } from '@skmtc/core'
import { GoComment } from '@/src/GoComment.ts'
import type { GoIdentifier } from '@/src/GoIdentifier.ts'

/** Constructor arguments for {@link GoDefinition}. */
export type GoDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: GoIdentifier
  value: Value
}

/**
 * A value that has a comment above its declaration. Go writes the
 * description of a declaration above it, where the value cannot render it.
 * A value with a `description` field gives it to its definition.
 */
export type GoDocumented = {
  description: string | undefined
}

/** Whether a definition's value carries a description for its declaration. */
export const isGoDocumented = (value: unknown): value is GoDocumented =>
  typeof value === 'object' && value !== null && 'description' in value &&
  (typeof value.description === 'string' || value.description === undefined)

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
 * The neutral `Lang.toDefinition` has no description for a projection, so
 * the value carries it: see {@link GoDocumented}.
 */
export class GoDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: GoIdentifier
  comment: GoComment

  constructor({ context, identifier, value }: GoDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.comment = new GoComment(isGoDocumented(value) ? value.description : undefined)
  }

  override toString(): string {
    return `${this.comment}${this.identifier}${this.value}`
  }
}
