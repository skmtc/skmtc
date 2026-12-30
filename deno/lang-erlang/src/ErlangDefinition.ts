import { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangDoc } from '@/src/ErlangDoc.ts'
import type { ErlangIdentifier } from '@/src/ErlangIdentifier.ts'

/** Constructor arguments for {@link ErlangDefinition}. */
export type ErlangDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: ErlangIdentifier
  value: Value
  /** The documentation of the declaration, a `-doc` attribute above it, or `nothing`. */
  description: Maybe<Stringable>
}

/**
 * Erlang's definition: the documentation of the declaration, the head
 * that the identifier renders, and the value.
 *
 * ```erlang
 * -doc "The id of an order.".         the documentation
 * -type order_id() :: binary().       the head, the value, and the period
 * ```
 *
 * By kind:
 *
 * - A `type` is one form, and the definition closes it with a period.
 * - A `function` has a value that renders its documentation, its spec and
 *   its clause, each with its own period:
 *   {@link import('@/src/ErlangFunction.ts').ErlangFunction}.
 * - A `module` has a value that renders the attributes of the module
 *   below its `-module` line, such as its `-moduledoc`. The file renders
 *   the types and the functions:
 *   {@link import('@/src/ErlangFile.ts').ErlangFile}.
 */
export class ErlangDefinition<
  Value extends GeneratedValue = GeneratedValue,
> extends DefinitionBase<Value> {
  declare identifier: ErlangIdentifier
  doc: ErlangDoc

  constructor({ context, identifier, value, description }: ErlangDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.doc = new ErlangDoc({ text: description })
  }

  override toString(): string {
    return `${this.doc}${this.identifier}${this.value}${this.identifier.type === 'type' ? '.' : ''}`
  }
}
