import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangList, type ErlangListItem } from '@/src/ErlangList.ts'

/**
 * A tuple, as a value, a pattern or a type: `{ok, pet_model:t()}`,
 * `{<<"limit">>, Limit}`. An absent item (`undefined`, `null`) is left out.
 */
export class ErlangTuple {
  items: ErlangList

  constructor(items: ErlangListItem<Stringable>[]) {
    this.items = ErlangList.toArguments(items)
  }

  toString(): string {
    return `{${this.items}}`
  }
}
