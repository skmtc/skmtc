import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftIndented } from '@/src/SwiftIndented.ts'
import { SwiftList, type SwiftListItem } from '@/src/SwiftList.ts'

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
 * It reads its statements when it renders, so a list that grows after the
 * constructor is complete in the output. A block with no statements
 * renders `{}`.
 */
export class SwiftBlock {
  statements: SwiftListItem<Stringable>[]
  separator: string

  constructor(statements: SwiftListItem<Stringable>[], { separator = '\n' }: SwiftBlockOptions = {}) {
    this.statements = statements
    this.separator = separator
  }

  toString(): string {
    const statements = new SwiftList(this.statements, { separator: this.separator })

    return statements.values.length === 0
      ? '{}'
      : `{
${new SwiftIndented(statements)}
}`
  }
}
