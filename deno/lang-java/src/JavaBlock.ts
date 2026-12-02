import type { Stringable } from '@skmtc/core/dsl'
import { JavaIndented } from '@/src/JavaIndented.ts'
import { JavaList, type JavaListItem } from '@/src/JavaList.ts'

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
  items: JavaListItem<Stringable>[]
  separator: string

  constructor(items: JavaListItem<Stringable>[], { separator = '\n\n' }: JavaBlockOptions = {}) {
    this.items = items
    this.separator = separator
  }

  toString(): string {
    const items = new JavaList(this.items, { separator: this.separator })

    return items.values.length === 0
      ? '{}'
      : `{
${new JavaIndented(items)}
}`
  }
}
