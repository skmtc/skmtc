import type { DefinitionBase } from '@skmtc/core/Definition'
import { isErlangIdentifier } from '@/src/ErlangIdentifier.ts'
import { ErlangList } from '@/src/ErlangList.ts'
import { ErlangSignature } from '@/src/ErlangSignature.ts'

/** Constructor arguments for {@link ErlangExport}. */
export type ErlangExportArgs = {
  /** `export` lists functions, and `export_type` lists types. */
  attribute: 'export' | 'export_type'
  /** The definitions of that kind. One whose identifier is not `exported` is left out. */
  definitions: DefinitionBase[]
}

/** One export attribute of a module: `-export([decode/1, encode/1]).` */
export class ErlangExport {
  attribute: 'export' | 'export_type'
  signatures: ErlangList<ErlangSignature>

  constructor({ attribute, definitions }: ErlangExportArgs) {
    this.attribute = attribute

    this.signatures = ErlangList.toArguments(
      definitions
        .map((definition) => definition.identifier)
        .filter(isErlangIdentifier)
        .filter((identifier) => identifier.exported)
        .map((identifier) => new ErlangSignature(identifier)),
    )
  }

  toString(): string {
    return `-${this.attribute}([${this.signatures}]).`
  }
}
