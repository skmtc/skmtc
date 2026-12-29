import type { Stringable } from '@skmtc/core/Stringable'
import { BloodIndented } from '@/src/BloodIndented.ts'
import { BloodList, type BloodListItem } from '@/src/BloodList.ts'

/** Options for {@link BloodBlock}. */
export type BloodBlockOptions = {
  /** What stands between two items. Defaults to a line break. */
  separator?: string
}

/**
 * Items in braces, one on each line: the fields of a struct, the variants
 * of an enum, the functions of a service, the arms of a `match`.
 *
 * It reads its items when it renders, so a list that grows after the
 * constructor (the members of an Index) is complete in the output. A block
 * with no items renders `{}`.
 */
export class BloodBlock {
  items: BloodListItem<Stringable>[]
  separator: string

  constructor(items: BloodListItem<Stringable>[], { separator = '\n' }: BloodBlockOptions = {}) {
    this.items = items
    this.separator = separator
  }

  toString(): string {
    const items = new BloodList(this.items, { separator: this.separator })

    return items.values.length === 0
      ? '{}'
      : `{
${new BloodIndented(items)}
}`
  }
}
