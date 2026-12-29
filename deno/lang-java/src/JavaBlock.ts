import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { JavaIndented } from '@/src/JavaIndented.ts'

/**
 * An item of a {@link JavaBlock}: one member, or a list of members. A
 * list can grow after the block is made, such as the methods of an Index.
 */
export type JavaBlockItem = Stringable | Maybe<Stringable> | (Stringable | Maybe<Stringable>)[]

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
  items: JavaBlockItem[]
  separator: string

  constructor(items: JavaBlockItem[], { separator = '\n\n' }: JavaBlockOptions = {}) {
    this.items = items
    this.separator = separator
  }

  /** A line for each item, with no blank line between: the statements that belong together. */
  static toLines(items: JavaBlockItem[]): JavaBlock {
    return new JavaBlock(items, { separator: '\n' })
  }

  toString(): string {
    const items = new List(this.items.flat(), this.separator)

    return items.isNothing()
      ? '{}'
      : `{
${new JavaIndented(items)}
}`
  }
}
