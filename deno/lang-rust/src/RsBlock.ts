import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RsIndented } from '@/src/RsIndented.ts'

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
  items: List

  constructor(items: (Stringable | Maybe<Stringable>)[], { separator = '\n' }: RsBlockOptions = {}) {
    this.items = new List(items, separator)
  }

  toString(): string {
    return this.items.isNothing()
      ? '{}'
      : `{
${new RsIndented(this.items)}
}`
  }
}
