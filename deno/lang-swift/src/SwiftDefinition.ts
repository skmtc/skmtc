import { DefinitionBase } from '@skmtc/core/dsl'
import type { GeneratedValue } from '@skmtc/core/dsl'
import type { GenerateContextType } from '@skmtc/core/generate'
import { SwiftComment } from '@/src/SwiftComment.ts'
import type { SwiftIdentifier } from '@/src/SwiftIdentifier.ts'

/** Constructor arguments for {@link SwiftDefinition}. */
export type SwiftDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: SwiftIdentifier
  value: Value
  /** The comment above the declaration. With none, it is the `description` of the value. */
  description?: string
}

/**
 * A value that has a comment above its declaration. Swift writes the
 * documentation of a declaration above it, where the value cannot render
 * it. A value with a `description` field gives it to its definition.
 */
export type SwiftDocumented = {
  description: string | undefined
}

/** Whether a definition's value carries a description for its declaration. */
export const isSwiftDocumented = (value: unknown): value is SwiftDocumented =>
  typeof value === 'object' && value !== null && 'description' in value &&
  (typeof value.description === 'string' || value.description === undefined)

/**
 * Swift's definition: the comment of the declaration, the head that the
 * identifier renders, and the value.
 *
 * ```swift
 * /// A pet in the store.                      the comment, from the value
 * public struct Pet: Codable, Sendable {       the head, then the value
 *     public var id: Int
 * }
 * ```
 *
 * The engine passes no description for a projection, so the value
 * carries it: see {@link SwiftDocumented}. A `description` argument comes
 * first.
 */
export class SwiftDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: SwiftIdentifier
  comment: SwiftComment

  constructor({ context, identifier, value, description }: SwiftDefinitionArgs<Value>) {
    super({ context, identifier, value })

    const valueDescription = isSwiftDocumented(value) ? value.description : undefined

    this.comment = new SwiftComment(description ?? valueDescription)
  }

  override toString(): string {
    return `${this.comment}${this.identifier}${this.value}`
  }
}
