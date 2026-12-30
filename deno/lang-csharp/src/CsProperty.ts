import { type Maybe, nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { CsAttributes, type CsAttribute } from '@/src/CsAttribute.ts'
import { CsDocComment } from '@/src/CsDocComment.ts'

/** Constructor arguments for {@link CsProperty}. */
export type CsPropertyArgs = {
  /** The C# name, in Pascal case. */
  name: string
  type: Stringable
  /** Whether the code that makes the object must set the property. */
  required: boolean
  attributes?: (CsAttribute | Maybe<CsAttribute>)[]
  description: Maybe<Stringable>
}

/**
 * One property of a record, with its comment and its attributes above it:
 *
 * ```csharp
 * /// <summary>
 * /// The name of the pet.
 * /// </summary>
 * [JsonPropertyName("name")]
 * public required string Name { get; init; }
 * ```
 *
 * The property is set once, when the object is made (`init`). A `required`
 * property stops the build when an object initializer leaves it out, and
 * `System.Text.Json` refuses JSON that has no value for it.
 */
export class CsProperty {
  name: string
  type: Stringable
  required: boolean
  attributes: CsAttributes
  comment: CsDocComment

  constructor({ name, type, required, attributes = [], description }: CsPropertyArgs) {
    this.name = name
    this.type = type
    this.required = required
    this.attributes = new CsAttributes(attributes)
    this.comment = new CsDocComment({ summary: description, remarks: nothing })
  }

  toString(): string {
    return `${this.comment}${this.attributes}public ${this.required ? 'required ' : ''}${this.type} ${this.name} { get; init; }`
  }
}
