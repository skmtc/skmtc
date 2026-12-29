import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftIndented } from '@/src/SwiftIndented.ts'

/** Options for {@link SwiftBlock}. */
export type SwiftBlockOptions = {
  /** What stands between two statements. Defaults to a line break. */
  separator?: string
}

/**
 * A block in braces: the body of a type, of a function, of a `switch`.
 *
 * ```swift
 * {
 *     self.id = id
 *     self.name = name
 * }
 * ```
 *
 * A block with no statements renders `{}`. The block takes its statements
 * in the constructor. A member that gets its parts later is a
 * {@link import('@/src/SwiftMemberSet.ts').SwiftMemberSet}.
 */
export class SwiftBlock {
  statements: List
  body: SwiftIndented

  constructor(statements: (Stringable | Maybe<Stringable>)[], { separator = '\n' }: SwiftBlockOptions = {}) {
    this.statements = new List(statements, separator)
    this.body = new SwiftIndented(this.statements)
  }

  toString(): string {
    return this.statements.isNothing()
      ? '{}'
      : `{
${this.body}
}`
  }
}
