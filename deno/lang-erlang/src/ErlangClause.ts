import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangIndented } from '@/src/ErlangIndented.ts'

/** Constructor arguments for {@link ErlangClause}. */
export type ErlangClauseArgs = {
  /** What stands before the arrow: a pattern, or the parameters of a `fun` in parentheses. */
  head: Stringable
  /** The expression that the clause gives. */
  body: Stringable
}

/**
 * One clause of a `case`, a `fun` or a function: a head, an arrow, and the
 * body one level deeper.
 *
 * ```erlang
 * <<"pending">> ->
 *     pending
 * ```
 *
 * The clause writes no `;` and no `.`: the list that holds the clauses
 * separates them.
 */
export class ErlangClause {
  head: Stringable
  body: ErlangIndented

  constructor({ head, body }: ErlangClauseArgs) {
    this.head = head
    this.body = new ErlangIndented(body)
  }

  toString(): string {
    return `${this.head} ->
${this.body}`
  }
}
