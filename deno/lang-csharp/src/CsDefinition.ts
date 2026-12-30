import { DefinitionBase } from '@skmtc/core/Definition'
import { toValueDescription } from '@skmtc/core/Documented'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { Maybe, nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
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
  description: Maybe<string>
}

/**
 * What a value gives to its definition. C# writes four parts of a
 * declaration where the value cannot render them: above the declaration,
 * and before the name. A projection that has one of them states it in a
 * field of this name:
 *
 * - `description`: the text of the `/// <summary>` comment above the
 *   declaration;
 * - `remarks`: the text of the `/// <remarks>` comment below the summary;
 * - `attributes`: the attributes above the declaration;
 * - `returnType`: the type before the name of a method.
 *
 * The engine passes none of the four for a projection, so the value
 * carries them.
 */
export type CsDeclared = {
  description?: Maybe<Stringable>
  remarks?: Maybe<Stringable>
  attributes?: CsAttributes
  returnType?: Maybe<Stringable>
}

/** Whether a definition's value can carry the parts of {@link CsDeclared}. */
export const isCsDeclared = (value: unknown): value is CsDeclared =>
  typeof value === 'object' &&
  value !== null &&
  (!('attributes' in value) ||
    value.attributes === undefined ||
    value.attributes instanceof CsAttributes)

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
 * The value states the comment, its remarks, the attributes and the return
 * type of a method in the fields of {@link CsDeclared}. A `description` argument
 * comes before the one of the value. A method whose value has no
 * `returnType` gets the head that its identifier renders.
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

    const declared: CsDeclared = isCsDeclared(value) ? value : {}

    this.comment = new CsDocComment({
      summary: description.or(toValueDescription(value)),
      remarks: Maybe.fromUndefined(declared.remarks)
    })
    this.attributes = Maybe.fromUndefined(declared.attributes).valueOrElse(() => new CsAttributes([]))

    const returnType = Maybe.fromUndefined(declared.returnType)

    this.head = returnType
      .map(() =>
        identifier.type === 'method' ? new CsMethodHead({ identifier, returnType }) : nothing
      )
      .valueOr(identifier)
  }

  override toString(): string {
    return `${this.comment}${this.attributes}${this.head}${this.value}`
  }
}
