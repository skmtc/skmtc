import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangIndented } from '@/src/ErlangIndented.ts'
import { ErlangList, type ErlangListItem } from '@/src/ErlangList.ts'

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
 * clause (`undefined`, `null`) is left out.
 */
export class ErlangFun {
  clauses: ErlangIndented

  constructor(clauses: ErlangListItem<Stringable>[]) {
    this.clauses = new ErlangIndented(ErlangList.toClauses(clauses))
  }

  toString(): string {
    return `fun
${this.clauses}
end`
  }
}
