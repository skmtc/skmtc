import { DefinitionBase } from '@skmtc/core/dsl'
import type { GeneratedValue } from '@skmtc/core/dsl'
import type { GenerateContextType } from '@skmtc/core/generate'
import { ErlangDoc } from '@/src/ErlangDoc.ts'
import type { ErlangIdentifier } from '@/src/ErlangIdentifier.ts'

/** Constructor arguments for {@link ErlangDefinition}. */
export type ErlangDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: ErlangIdentifier
  value: Value
  /** The documentation of the declaration. */
  description?: string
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
 * - A `function` has a value that renders its spec and its clauses, each
 *   with its own period:
 *   {@link import('@/src/ErlangFunction.ts').ErlangFunction}.
 * - A `module` has a value that renders every form of the module, each
 *   with its own period. Its documentation is a `-moduledoc`.
 */
export class ErlangDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: ErlangIdentifier
  doc: ErlangDoc

  constructor({ context, identifier, value, description }: ErlangDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.doc = new ErlangDoc({
      text: description,
      attribute: identifier.type === 'module' ? 'moduledoc' : 'doc'
    })
  }

  override toString(): string {
    return `${this.doc}${this.identifier}${this.value}${this.identifier.type === 'type' ? '.' : ''}`
  }
}
