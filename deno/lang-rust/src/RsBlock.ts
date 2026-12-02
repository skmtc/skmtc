import type { Stringable } from '@skmtc/core/Stringable'
import { RsIndented } from '@/src/RsIndented.ts'
import { RsList, type RsListItem } from '@/src/RsList.ts'

/** Options for {@link RsBlock}. */
export type RsBlockOptions = {
  /** What stands between two items. Defaults to a line break. */
  separator?: string
}

/**
 * A block in braces: the body of a struct, of an enum, of a function.
 *
 * ```rust
 * {
 *     pub id: String,
 *     pub name: String,
 * }
 * ```
 *
 * It reads its items when it renders, so a list that grows after the
 * constructor is complete in the output. A block with no items renders
 * `{}`.
 */
export class RsBlock {
  items: RsListItem<Stringable>[]
  separator: string

  constructor(items: RsListItem<Stringable>[], { separator = '\n' }: RsBlockOptions = {}) {
    this.items = items
    this.separator = separator
  }

  toString(): string {
    const items = new RsList(this.items, { separator: this.separator })

    return items.values.length === 0
      ? '{}'
      : `{
${new RsIndented(items)}
}`
  }
}
