import { DefinitionBase } from '@skmtc/core/dsl'
import type { GeneratedValue, Stringable } from '@skmtc/core/dsl'
import type { GenerateContextType } from '@skmtc/core/generate'
import { CsAttributes } from '@/src/CsAttribute.ts'
import { CsDocComment } from '@/src/CsDocComment.ts'
import type { CsIdentifier } from '@/src/CsIdentifier.ts'
import { CsMethodHead } from '@/src/CsMethodHead.ts'

/** Constructor arguments for {@link CsDefinition}. */
export type CsDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: CsIdentifier
  value: Value
  /** The comment above the declaration. With none, it is the `description` of the value. */
  description?: string
}

/**
 * A value that has a comment above its declaration. C# writes the
 * description of a declaration above it, where the value cannot render it.
 * A value with a `description` field gives it to its definition.
 */
export type CsDocumented = {
  description: string | undefined
}

/** Whether a definition's value carries a description for its declaration. */
export const isCsDocumented = (value: unknown): value is CsDocumented =>
  typeof value === 'object' && value !== null && 'description' in value &&
  (typeof value.description === 'string' || value.description === undefined)

/**
 * A value that has attributes above its declaration, where the value
 * cannot render them. A value with an `attributes` field that is a
 * {@link CsAttributes} gives it to its definition.
 */
export type CsAttributed = {
  attributes: CsAttributes
}

/** Whether a definition's value carries attributes for its declaration. */
export const isCsAttributed = (value: unknown): value is CsAttributed =>
  typeof value === 'object' && value !== null && 'attributes' in value &&
  value.attributes instanceof CsAttributes

/**
 * A value that gives the return type of its method. C# writes the return
 * type before the name, where the value cannot render it. A value with a
 * `returnType` field gives it to its definition.
 */
export type CsTyped = {
  returnType: Stringable
}

/** Whether a definition's value carries the return type of its method. */
export const isCsTyped = (value: unknown): value is CsTyped =>
  typeof value === 'object' && value !== null && 'returnType' in value &&
  value.returnType !== undefined && value.returnType !== null

/**
 * C#'s definition: the comment of the declaration, its attributes, the
 * head that the identifier renders, and the value.
 *
 * ```csharp
 * /// <summary>                                   the comment, from the value
 * /// The state of a pet.
 * /// </summary>
 * [JsonConverter(typeof(…))]                      the attributes, from the value
 * public enum PetStatus                           the head
 * {                                               the value
 *     Available
 * }
 * ```
 *
 * The engine passes no description for a projection, so the value carries
 * it: see {@link CsDocumented} and {@link CsAttributed}. A `description`
 * argument comes first. An alias has no comment: C# has no documentation
 * for a `using`.
 *
 * The head of a method has its return type, which the value can carry
 * too: see {@link CsTyped}.
 */
export class CsDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: CsIdentifier
  comment: CsDocComment
  attributes: CsAttributes
  head: CsIdentifier | CsMethodHead

  constructor({ context, identifier, value, description }: CsDefinitionArgs<Value>) {
    super({ context, identifier, value })

    const valueDescription = isCsDocumented(value) ? value.description : undefined

    // The compiler warns about a documentation comment above a `using`.
    this.comment = new CsDocComment(
      identifier.type === 'alias' ? undefined : description ?? valueDescription
    )
    this.attributes = isCsAttributed(value) ? value.attributes : new CsAttributes([])

    this.head =
      identifier.type === 'method' && isCsTyped(value)
        ? new CsMethodHead({ identifier, returnType: value.returnType })
        : identifier
  }

  override toString(): string {
    return `${this.comment}${this.attributes}${this.head}${this.value}`
  }
}
