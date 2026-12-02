import type { Stringable } from '@skmtc/core/Stringable'
import { RubyIndented } from '@/src/RubyIndented.ts'
import { RubyList, type RubyListItem } from '@/src/RubyList.ts'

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
  items: RubyList

  constructor(items: RubyListItem<Stringable>[]) {
    this.items = RubyList.toEntries(items)
  }

  toString(): string {
    return this.items.values.length === 0
      ? '[]'
      : `[
${new RubyIndented(this.items)}
]`
  }
}
