import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { BloodIndented } from '@/src/BloodIndented.ts'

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
  items: List

  constructor(
    items: (Stringable | Maybe<Stringable>)[],
    { separator = '\n' }: BloodBlockOptions = {}
  ) {
    this.items = new List(items, separator)
  }

  toString(): string {
    return this.items.isNothing()
      ? '{}'
      : `{
${new BloodIndented(this.items)}
}`
  }
}
