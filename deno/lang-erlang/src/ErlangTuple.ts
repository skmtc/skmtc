import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/**
 * A tuple, as a value, a pattern or a type: `{ok, pet_model:t()}`,
 * `{<<"limit">>, Limit}`. An absent item (a `Nothing`) is left out.
 */
export class ErlangTuple {
  items: List

  constructor(items: (Stringable | Maybe<Stringable>)[]) {
    this.items = new List(items)
  }

  toString(): string {
    return `{${this.items}}`
  }
}
