import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangIndented } from '@/src/ErlangIndented.ts'

/**
 * A `fun` with a clause for each case of its arguments.
 *
 * ```erlang
 * fun
 *     (<<"id">>, Value, Map) ->
 *         Map#{id => Value};
 *     (_, _, Map) ->
 *         Map
 * end
 * ```
 *
 * The head of each clause is the parameters in parentheses. An absent
 * clause (a `Nothing`) is left out.
 */
export class ErlangFun {
  clauses: ErlangIndented

  constructor(clauses: (Stringable | Maybe<Stringable>)[]) {
    this.clauses = new ErlangIndented(new List(clauses, ';\n'))
  }

  toString(): string {
    return `fun
${this.clauses}
end`
  }
}
