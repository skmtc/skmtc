import type { DefinitionBase } from '@skmtc/core/Definition'
import { isErlangIdentifier } from '@/src/ErlangIdentifier.ts'
import { ErlangIndented } from '@/src/ErlangIndented.ts'
import { ErlangList } from '@/src/ErlangList.ts'
import { ErlangSignature } from '@/src/ErlangSignature.ts'

/** Constructor arguments for {@link ErlangExport}. */
export type ErlangExportArgs = {
  /** `export` lists functions, and `export_type` lists types. */
  attribute: 'export' | 'export_type'
  /** The definitions of that kind. One whose identifier is not `exported` is left out. */
  definitions: DefinitionBase[]
}

/**
 * One export attribute of a module. One signature is on the line of the
 * attribute, and more than one are each on a line of their own, as
 * `erlfmt` writes a list that is too long for one line:
 *
 * ```erlang
 * -export_type([t/0]).
 * -export([
 *     decode/1,
 *     encode/1
 * ]).
 * ```
 */
export class ErlangExport {
  attribute: 'export' | 'export_type'
  signatures: ErlangList<ErlangSignature> | ErlangExportLines

  constructor({ attribute, definitions }: ErlangExportArgs) {
    this.attribute = attribute

    const signatures = definitions
      .map((definition) => definition.identifier)
      .filter(isErlangIdentifier)
      .filter((identifier) => identifier.exported)
      .map((identifier) => new ErlangSignature(identifier))

    this.signatures = signatures.length > 1
      ? new ErlangExportLines(signatures)
      : ErlangList.toArguments(signatures)
  }

  toString(): string {
    return `-${this.attribute}([${this.signatures}]).`
  }
}

/** The signatures of an export attribute, each on a line of its own, between the brackets. */
export class ErlangExportLines {
  signatures: ErlangIndented

  constructor(signatures: ErlangSignature[]) {
    this.signatures = new ErlangIndented(ErlangList.toSequence(signatures))
  }

  toString(): string {
    return `\n${this.signatures}\n`
  }
}
