import type { DefinitionBase } from '@skmtc/core/dsl'
import { ErlangDoc } from '@/src/ErlangDoc.ts'
import { ErlangExport } from '@/src/ErlangFile.ts'
import { isErlangIdentifier } from '@/src/ErlangIdentifier.ts'
import { ErlangList } from '@/src/ErlangList.ts'

/** Constructor arguments for {@link ErlangModule}. */
export type ErlangModuleArgs = {
  /** The documentation of the module. */
  description?: string
  /** The functions of the module: the `definitions` of its Index. */
  functions: DefinitionBase[]
}

/**
 * What a module of functions renders below its `-module` line: its
 * documentation, the `-export` attribute with each function, and then each
 * function.
 *
 * ```erlang
 * -moduledoc "Everything about your pets.".
 * -export([get_pets/1, create_pets/2]).
 *
 * -spec get_pets(…) -> … .
 * get_pets(Client) -> … .
 *
 * -spec create_pets(…) -> … .
 * create_pets(Client, Body) -> … .
 * ```
 *
 * It is the value of a `module` definition that is an Index. It reads
 * `functions` when it renders, so give it the array of the Index itself:
 * the functions arrive after the constructor.
 */
export class ErlangModule {
  doc: ErlangDoc
  functions: DefinitionBase[]

  constructor({ description, functions }: ErlangModuleArgs) {
    this.doc = new ErlangDoc({ text: description, attribute: 'moduledoc' })
    this.functions = functions
  }

  toString(): string {
    const signatures = this.functions
      .map(definition => definition.identifier)
      .filter(isErlangIdentifier)
      .map(identifier => identifier.signature)

    const forms = ErlangList.toParagraphs([
      new ErlangExport({ attribute: 'export', signatures }),
      ...this.functions
    ])

    return `${this.doc}${forms}`
  }
}
