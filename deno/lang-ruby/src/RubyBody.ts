import type { Stringable } from '@skmtc/core/Stringable'
import { RubyIndented } from '@/src/RubyIndented.ts'
import { RubyList, type RubyListItem } from '@/src/RubyList.ts'

/** Options for {@link RubyBody}. */
export type RubyBodyOptions = {
  /** What stands between two statements. Defaults to a blank line. */
  separator?: string
}

/**
 * The body of a `class` or a `module`, with the `end` that closes it:
 * what follows the head `module PetStatus`.
 *
 * ```ruby
 * module PetStatus
 *   AVAILABLE = "available"
 *   SOLD = "sold"
 * end
 * ```
 *
 * It reads its statements when it renders, so a list that grows after the
 * constructor is complete in the output. A body with no statements
 * renders the `end` alone.
 */
export class RubyBody {
  statements: RubyListItem<Stringable>[]
  separator: string

  constructor(statements: RubyListItem<Stringable>[], { separator = '\n\n' }: RubyBodyOptions = {}) {
    this.statements = statements
    this.separator = separator
  }

  toString(): string {
    const statements = new RubyList(this.statements, { separator: this.separator })

    return statements.values.length === 0
      ? `
end`
      : `
${new RubyIndented(statements)}
end`
  }
}
