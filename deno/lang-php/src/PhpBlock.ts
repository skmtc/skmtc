import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { PhpIndented } from '@/src/PhpIndented.ts'

/** Options for {@link PhpBlock}. */
export type PhpBlockOptions = {
  /** What stands between two items. Defaults to a line break. */
  separator?: string
}

/**
 * A block in braces: the body of a class, of an enum, of a method.
 *
 * ```php
 * {
 *     return new self(
 *         id: $data['id'],
 *     );
 * }
 * ```
 *
 * PSR-12 puts the opening brace of a class and of a method on a line of
 * its own, so the block starts at column 0 of the line after the head.
 *
 * It reads its items when it renders, so a list that grows after the
 * constructor is complete in the output. A block with no items renders
 * the two braces, each on its own line.
 */
export class PhpBlock {
  items: (Stringable | Maybe<Stringable>)[]
  separator: string

  constructor(items: (Stringable | Maybe<Stringable>)[], { separator = '\n' }: PhpBlockOptions = {}) {
    this.items = items
    this.separator = separator
  }

  toString(): string {
    const items = new List(this.items, this.separator)

    return items.isNothing()
      ? `{
}`
      : `{
${new PhpIndented(items)}
}`
  }
}
