import type { Stringable } from '@skmtc/core/Stringable'
import { CsIndented } from '@/src/CsIndented.ts'
import { CsList, type CsListItem } from '@/src/CsList.ts'

/** Options for {@link CsBlock}. */
export type CsBlockOptions = {
  /** What stands between two members. Defaults to a blank line. */
  separator?: string
}

/**
 * A block in braces, on lines of its own: the body of a record, of an
 * enum, of a method.
 *
 * ```csharp
 * {
 *     public required string Id { get; init; }
 *
 *     public string? Name { get; init; }
 * }
 * ```
 *
 * It reads its members when it renders, so a list that grows after the
 * constructor is complete in the output. A block with no members renders
 * `{\n}`.
 */
export class CsBlock {
  members: CsListItem<Stringable>[]
  separator: string

  constructor(members: CsListItem<Stringable>[], { separator = '\n\n' }: CsBlockOptions = {}) {
    this.members = members
    this.separator = separator
  }

  toString(): string {
    // The list is made here, and not in the constructor: the members
    // arrive after the constructor.
    const members = new CsList(this.members, { separator: this.separator })

    return members.values.length === 0
      ? '{\n}'
      : `{
${new CsIndented(members)}
}`
  }
}
