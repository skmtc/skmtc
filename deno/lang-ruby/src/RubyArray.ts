import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RubyIndented } from '@/src/RubyIndented.ts'

/**
 * An array, with one item on each line:
 *
 * ```ruby
 * [
 *   PENDING,
 *   SHIPPED
 * ]
 * ```
 *
 * An array with no item renders `[]`.
 */
export class RubyArray {
  items: List

  constructor(items: (Stringable | Maybe<Stringable>)[]) {
    this.items = new List(items, ',\n')
  }

  toString(): string {
    return this.items.isNothing()
      ? '[]'
      : `[
${new RubyIndented(this.items)}
]`
  }
}
