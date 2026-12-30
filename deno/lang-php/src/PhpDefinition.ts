import type { Maybe } from '@skmtc/core/Nothing'
import { DefinitionBase } from '@skmtc/core/Definition'
import { toValueDescription } from '@skmtc/core/Documented'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { GenerateContextType } from '@skmtc/core/generate'
import { PhpDocBlock, type PhpDocTag } from '@/src/PhpDocBlock.ts'
import type { PhpIdentifier } from '@/src/PhpIdentifier.ts'

/** Constructor arguments for {@link PhpDefinition}. */
export type PhpDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: PhpIdentifier
  value: Value
  /** The doc comment above the declaration. With `nothing`, it is the `description` of the value. */
  description: Maybe<string>
}

/**
 * A value that has tags in the doc comment above its declaration: the
 * `@param`, `@return` and `@throws` of a method. A value with a `tags`
 * field gives them to its definition.
 */
export type PhpTagged = {
  tags: (PhpDocTag | Maybe<PhpDocTag>)[]
}

/** Whether a definition's value carries tags for its doc comment. */
export const isPhpTagged = (value: unknown): value is PhpTagged =>
  typeof value === 'object' && value !== null && 'tags' in value && Array.isArray(value.tags)

/**
 * PHP's definition: the doc comment of the declaration, the head that the
 * identifier renders, and the value.
 *
 * ```php
 * /**
 *  * An order.                                     the comment, from the value
 *  *\/
 * final readonly class Order implements JsonSerializable    the head, then the value
 * {
 *     …
 * }
 * ```
 *
 * The engine passes no description for a projection, so the value
 * carries it: see {@link toValueDescription}. A `description` argument comes
 * first.
 */
export class PhpDefinition<
  Value extends GeneratedValue = GeneratedValue,
> extends DefinitionBase<Value> {
  declare identifier: PhpIdentifier
  doc: PhpDocBlock

  constructor({ context, identifier, value, description }: PhpDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.doc = new PhpDocBlock({
      description: description.or(toValueDescription(value)),
      tags: isPhpTagged(value) ? value.tags : [],
    })
  }

  override toString(): string {
    return `${this.doc}${this.identifier}${this.value}`
  }
}
