import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangIndented } from '@/src/ErlangIndented.ts'

/** Constructor arguments for {@link ErlangCase}. */
export type ErlangCaseArgs = {
  /** The expression that the clauses match. */
  subject: Stringable
  clauses: (Stringable | Maybe<Stringable>)[]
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
 * An absent clause (a `Nothing`) is left out.
 */
export class ErlangCase {
  subject: Stringable
  clauses: ErlangIndented

  constructor({ subject, clauses }: ErlangCaseArgs) {
    this.subject = subject
    this.clauses = new ErlangIndented(new List(clauses, ';\n'))
  }

  toString(): string {
    return `case ${this.subject} of
${this.clauses}
end`
  }
}
