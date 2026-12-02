import type { Stringable } from '@skmtc/core/dsl'
import { ErlangIndented } from '@/src/ErlangIndented.ts'
import { ErlangList, type ErlangListItem } from '@/src/ErlangList.ts'

/**
 * The type of a map, with one association on each line.
 *
 * ```erlang
 * #{
 *     id := binary(),
 *     notes => binary()
 * }
 * ```
 *
 * `:=` is a key that the map must have, and `=>` is one that it can have.
 * An absent association (`undefined`, `null`) is left out.
 */
export class ErlangMapType {
  associations: ErlangIndented

  constructor(associations: ErlangListItem<Stringable>[]) {
    this.associations = new ErlangIndented(ErlangList.toSequence(associations))
  }

  toString(): string {
    return `#{
${this.associations}
}`
  }
}
