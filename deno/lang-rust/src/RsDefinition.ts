import { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { RsAttributes } from '@/src/RsAttribute.ts'
import { RsDocComment } from '@/src/RsDocComment.ts'
import type { RsEntityType } from '@/src/createIdentifier.ts'
import type { RsIdentifier } from '@/src/RsIdentifier.ts'
import type { RsListItem } from '@/src/RsList.ts'

/** Constructor arguments for {@link RsDefinition}. */
export type RsDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: RsIdentifier
  value: Value
  /** The doc comment above the declaration. With none, it is the `description` of the value. */
  description?: string
}

/**
 * A value that has a doc comment above its declaration. Rust writes the
 * description of a declaration above it, where the value cannot render it.
 * A value with a `description` field gives it to its definition. The
 * description is a string, or a producer that the comment reads when it
 * renders.
 */
export type RsDocumented = {
  description: Stringable | undefined
}

/** Whether a definition's value carries a description for its declaration. */
export const isRsDocumented = (value: unknown): value is RsDocumented =>
  typeof value === 'object' && value !== null && 'description' in value &&
  (value.description === undefined || typeof value.description?.toString === 'function')

/**
 * A value that has attributes above its declaration: `#[derive(…)]`,
 * `#[serde(…)]`. They are above the head, where the value cannot render
 * them. A value with an `attributes` field gives them to its definition.
 * Each attribute is a producer that ends with its own line break.
 */
export type RsAttributed = {
  attributes: RsListItem<Stringable>[]
}

/** Whether a definition's value carries attributes for its declaration. */
export const isRsAttributed = (value: unknown): value is RsAttributed =>
  typeof value === 'object' && value !== null && 'attributes' in value &&
  Array.isArray(value.attributes)

/**
 * Rust's definition: the doc comment and the attributes of the
 * declaration, the head that the identifier renders, the value, and the
 * semicolon of an alias or a constant.
 *
 * ```rust
 * /// A pet in the store.                 the comment, from the value
 * #[derive(Debug, Clone)]                 the attributes, from the value
 * pub struct Pet {                        the head, then the value
 *     pub id: i64,
 * }
 * ```
 *
 * The engine passes no description for a projection, so the value
 * carries it: see {@link RsDocumented}. A `description` argument comes
 * first.
 */
export class RsDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: RsIdentifier
  comment: RsDocComment
  attributes: RsAttributes
  terminator: RsTerminator

  constructor({ context, identifier, value, description }: RsDefinitionArgs<Value>) {
    super({ context, identifier, value })

    const valueDescription = isRsDocumented(value) ? value.description : undefined

    this.comment = new RsDocComment(description ?? valueDescription)
    this.attributes = new RsAttributes(isRsAttributed(value) ? value.attributes : [])
    this.terminator = new RsTerminator(identifier.type)
  }

  override toString(): string {
    return `${this.comment}${this.attributes}${this.identifier}${this.value}${this.terminator}`
  }
}

/**
 * What ends a declaration: a semicolon for an alias and a constant, and
 * nothing for a declaration that ends with its own block.
 */
export class RsTerminator {
  type: RsEntityType

  constructor(type: RsEntityType) {
    this.type = type
  }

  toString(): string {
    return this.type === 'type' || this.type === 'const' ? ';' : ''
  }
}
