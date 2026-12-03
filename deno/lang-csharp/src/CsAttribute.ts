import type { Stringable } from '@skmtc/core/Stringable'
import { CsList, type CsListItem } from '@/src/CsList.ts'

/** Constructor arguments for {@link CsAttribute}. */
export type CsAttributeArgs = {
  /** The name of the attribute class, with no `Attribute` at its end: `JsonPropertyName`. */
  name: string
  /** The arguments, as C# writes them: `"id"`, `Condition = JsonIgnoreCondition.Never`. */
  arguments?: CsListItem<Stringable>[]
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
  arguments: CsList

  constructor({ name, arguments: values = [] }: CsAttributeArgs) {
    this.name = name
    this.arguments = CsList.toArguments(values)
  }

  toString(): string {
    return this.arguments.values.length === 0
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
  attributes: CsList<CsAttribute>

  constructor(attributes: CsListItem<CsAttribute>[]) {
    this.attributes = new CsList(attributes, { separator: '' })
  }

  toString(): string {
    return `${this.attributes}`
  }
}
