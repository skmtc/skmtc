import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link CsAttribute}. */
export type CsAttributeArgs = {
  /** The name of the attribute class, with no `Attribute` at its end: `JsonPropertyName`. */
  name: string
  /** The arguments, as C# writes them: `"id"`, `Condition = JsonIgnoreCondition.Never`. */
  arguments?: (Stringable | Maybe<Stringable>)[]
}

/**
 * One attribute, with a line break after it:
 *
 * ```csharp
 * [JsonPropertyName("id")]
 * ```
 *
 * An attribute with no arguments has no brackets: `[Obsolete]`.
 *
 * The package names no attribute of its own. The generator that knows the
 * library gives the name, and registers the namespace of the attribute.
 */
export class CsAttribute {
  name: string
  arguments: List

  constructor({ name, arguments: values = [] }: CsAttributeArgs) {
    this.name = name
    this.arguments = new List(values)
  }

  toString(): string {
    return this.arguments.isNothing()
      ? `[${this.name}]
`
      : `[${this.name}(${this.arguments})]
`
  }
}

/**
 * The attributes above a declaration or a member: each on a line of its
 * own. A member with no attributes renders nothing.
 */
export class CsAttributes {
  attributes: List<CsAttribute>

  constructor(attributes: (CsAttribute | Maybe<CsAttribute>)[]) {
    this.attributes = new List(attributes, '')
  }

  toString(): string {
    return `${this.attributes}`
  }
}
