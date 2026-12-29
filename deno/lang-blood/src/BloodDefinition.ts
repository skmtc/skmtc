import { DefinitionBase } from '@skmtc/core/Definition'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { Maybe, Nothing, nothing, Present } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import type { BloodAttribute } from '@/src/BloodAttribute.ts'
import { BloodDocComment } from '@/src/BloodDocComment.ts'
import type { BloodIdentifier } from '@/src/BloodIdentifier.ts'
import type { BloodTraitImpl } from '@/src/BloodTraitImpl.ts'

/** Constructor arguments for {@link BloodDefinition}. */
export type BloodDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: BloodIdentifier
  value: Value
  /** The doc comment above the declaration. With none, it is the `description` of the value. */
  description?: string
}

/** A value that has a doc comment above its declaration. */
export type BloodDocumented = {
  description: Maybe<Stringable>
}

/** Whether a definition's value carries a description for its declaration. */
export const isBloodDocumented = (value: unknown): value is BloodDocumented =>
  typeof value === 'object' && value !== null && 'description' in value &&
  (Present.is(value.description) || Nothing.is(value.description))

/** A value that has attributes above its declaration: `@derive(std.Json, Eq, Show)`. */
export type BloodAttributed = {
  attributes: BloodAttribute[]
}

/** Whether a definition's value carries attributes for its declaration. */
export const isBloodAttributed = (value: unknown): value is BloodAttributed =>
  typeof value === 'object' && value !== null && 'attributes' in value &&
  Array.isArray(value.attributes)

/** A value that has blocks after its declaration, which implement traits for the type. */
export type BloodImplemented = {
  implementations: BloodTraitImpl[]
}

/** Whether a definition's value carries blocks that implement traits for its type. */
export const isBloodImplemented = (value: unknown): value is BloodImplemented =>
  typeof value === 'object' && value !== null && 'implementations' in value &&
  Array.isArray(value.implementations)

/**
 * Blood's definition: what stands above the declaration, the head that the
 * identifier renders, the value, and the traits that the type implements by
 * hand.
 *
 * ```blood
 * /// The decoration of a cake.       the comment, from the value
 * @derive(Eq, Show)                   the attributes, from the value
 * pub enum Decoration {               the head, then the value
 *     Topper(Topper),
 * }
 *
 * impl std.Json for Decoration { … }  the implementations, from the value
 * ```
 */
export class BloodDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: BloodIdentifier
  comment: BloodDocComment
  attributes: BloodAttribute[]
  implementations: BloodTraitImpl[]

  constructor({ context, identifier, value, description }: BloodDefinitionArgs<Value>) {
    super({ context, identifier, value })

    const valueDescription = isBloodDocumented(value) ? value.description : nothing

    this.comment = new BloodDocComment(Maybe.fromUndefined(description).or(valueDescription))
    this.attributes = isBloodAttributed(value) ? value.attributes : []
    this.implementations = isBloodImplemented(value) ? value.implementations : []
  }

  override toString(): string {
    const implementations = this.implementations
      .map(implementation => `\n\n${implementation} for ${this.identifier.name} ${implementation.body}`)
      .join('')

    return `${this.comment}${this.attributes.join('')}${this.identifier}${this.value}${implementations}`
  }
}
