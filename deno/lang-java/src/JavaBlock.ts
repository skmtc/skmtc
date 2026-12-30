import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { JavaIndented } from '@/src/JavaIndented.ts'

/**
 * An item of a {@link JavaBlock}: one member, or a `List` of members.
 * Members that arrive after the block is made, such as the methods of an
 * Index, are a `List` on their array.
 */
export type JavaBlockItem = Stringable | Maybe<Stringable>

/** Options for {@link JavaBlock}. */
export type JavaBlockOptions = {
  /** What stands between two items. Defaults to a blank line. */
  separator?: string
}

/**
 * A block in braces: the body of a type, of a method, of a constructor.
 *
 * ```java
 * {
 *   this.value = value;
 * }
 * ```
 *
 * It reads its items when it renders, so a list that grows after the
 * constructor is complete in the output. A block with no items renders
 * `{}`.
 */
export class JavaBlock {
  items: List
  /** The items, one level deeper. */
  body: JavaIndented

  constructor(items: JavaBlockItem[], { separator = '\n\n' }: JavaBlockOptions = {}) {
    this.items = new List(items, separator)
    this.body = new JavaIndented(this.items)
  }

  /** A line for each item, with no blank line between: the statements that belong together. */
  static toLines(items: JavaBlockItem[]): JavaBlock {
    return new JavaBlock(items, { separator: '\n' })
  }

  toString(): string {
    return this.items.isNothing()
      ? '{}'
      : `{
${this.body}
}`
  }
}
