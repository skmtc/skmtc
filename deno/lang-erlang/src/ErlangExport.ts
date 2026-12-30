import { List } from '@skmtc/core/List'
import type { ErlangIdentifier } from '@/src/ErlangIdentifier.ts'
import { ErlangIndented } from '@/src/ErlangIndented.ts'
import { ErlangSignature } from '@/src/ErlangSignature.ts'

/** Constructor arguments for {@link ErlangExport}. */
export type ErlangExportArgs = {
  /** `export` lists functions, and `export_type` lists types. */
  attribute: 'export' | 'export_type'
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
 *
 * A file with no function has no `-export`. A file whose functions are all
 * private has `-export([])`.
 */
export class ErlangExport {
  attribute: 'export' | 'export_type'
  /** The names of that kind that the file declares, private ones too. */
  identifiers: ErlangIdentifier[] = []
  /** The names that the attribute lists. */
  signatures: ErlangSignature[] = []
  line: List<ErlangSignature> = new List(this.signatures)
  lines: ErlangExportLines = new ErlangExportLines(this.signatures)

  constructor({ attribute }: ErlangExportArgs) {
    this.attribute = attribute
  }

  /** Adds a name that the file declares. One that is not `exported` is not in the list. */
  add(identifier: ErlangIdentifier): void {
    this.identifiers.push(identifier)

    if (identifier.exported) {
      this.signatures.push(new ErlangSignature(identifier))
    }
  }

  isNothing(): boolean {
    return this.identifiers.length === 0
  }

  toString(): string {
    return `-${this.attribute}([${this.signatures.length > 1 ? this.lines : this.line}]).`
  }
}

/** The signatures of an export attribute, each on a line of its own, between the brackets. */
export class ErlangExportLines {
  signatures: ErlangIndented

  constructor(signatures: ErlangSignature[]) {
    this.signatures = new ErlangIndented(new List(signatures, ',\n'))
  }

  toString(): string {
    return `\n${this.signatures}\n`
  }
}
