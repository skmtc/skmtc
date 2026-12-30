import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { CsIndented } from '@/src/CsIndented.ts'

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
  members: List
  /** The members, one level deeper. */
  body: CsIndented

  constructor(members: (Stringable | Maybe<Stringable>)[], { separator = '\n\n' }: CsBlockOptions = {}) {
    this.members = new List(members, separator)
    this.body = new CsIndented(this.members)
  }

  toString(): string {
    return this.members.isNothing()
      ? '{\n}'
      : `{
${this.body}
}`
  }
}
