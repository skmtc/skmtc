import { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { Maybe } from '@skmtc/core/Nothing'
import { isSwiftAttributed, SwiftAttributes } from '@/src/SwiftAttributes.ts'
import { SwiftComment } from '@/src/SwiftComment.ts'
import type { SwiftIdentifier } from '@/src/SwiftIdentifier.ts'

/** Constructor arguments for {@link SwiftDefinition}. */
export type SwiftDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: SwiftIdentifier
  value: Value
  /** The comment above the declaration. With `nothing`, it is the `comment` of the value. */
  description: Maybe<string>
}

/**
 * A value that has a comment above its declaration. Swift writes the
 * documentation of a declaration above it, where the value cannot render
 * it. A value that implements this type gives its comment to its
 * definition: it has a field named `comment` that holds a
 * {@link SwiftComment}.
 *
 * ```ts
 * class Pet extends PetBase implements SwiftDocumented {
 *   comment: SwiftComment
 *
 *   constructor(args) {
 *     super(args)
 *     this.comment = new SwiftComment(schema.description)
 *   }
 * }
 * ```
 */
export type SwiftDocumented = {
  comment: SwiftComment
}

/** Whether a definition's value carries a comment for its declaration. */
export const isSwiftDocumented = (value: unknown): value is SwiftDocumented =>
  typeof value === 'object' && value !== null && 'comment' in value &&
  value.comment instanceof SwiftComment

/**
 * Swift's definition: the comment of the declaration, its attributes,
 * the head that the identifier renders, and the value.
 *
 * ```swift
 * /// A pet in the store.                      the comment, from the value
 * @available(*, deprecated)                    the attributes, from the value
 * public struct Pet: Codable, Sendable {       the head, then the value
 *     public var id: Int
 * }
 * ```
 *
 * The engine passes no description for a projection, so the value
 * carries the comment: see {@link SwiftDocumented}. A `description`
 * argument comes first. The value carries the attributes too: see
 * {@link import('@/src/SwiftAttributes.ts').SwiftAttributed}.
 */
export class SwiftDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: SwiftIdentifier
  comment: SwiftComment
  attributes: SwiftAttributes

  constructor({ context, identifier, value, description }: SwiftDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.attributes = isSwiftAttributed(value) ? value.attributes : new SwiftAttributes([])

    this.comment = description.isNothing() && isSwiftDocumented(value)
      ? value.comment
      : new SwiftComment(description)
  }

  override toString(): string {
    return `${this.comment}${this.attributes}${this.identifier}${this.value}`
  }
}
