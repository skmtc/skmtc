import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangIndented } from '@/src/ErlangIndented.ts'
import { ErlangList, type ErlangListItem } from '@/src/ErlangList.ts'

/** Constructor arguments for {@link ErlangCase}. */
export type ErlangCaseArgs = {
  /** The expression that the clauses match. */
  subject: Stringable
  clauses: ErlangListItem<Stringable>[]
}

/**
 * A `case` expression.
 *
 * ```erlang
 * case Json of
 *     <<"pending">> ->
 *         pending;
 *     <<"shipped">> ->
 *         shipped
 * end
 * ```
 *
 * An absent clause (`undefined`, `null`) is left out.
 */
export class ErlangCase {
  subject: Stringable
  clauses: ErlangIndented

  constructor({ subject, clauses }: ErlangCaseArgs) {
    this.subject = subject
    this.clauses = new ErlangIndented(ErlangList.toClauses(clauses))
  }

  toString(): string {
    return `case ${this.subject} of
${this.clauses}
end`
  }
}
