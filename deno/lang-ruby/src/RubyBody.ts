import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RubyIndented } from '@/src/RubyIndented.ts'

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
  statements: List

  constructor(statements: (Stringable | Maybe<Stringable>)[], { separator = '\n\n' }: RubyBodyOptions = {}) {
    // The list holds the array itself, so it has each statement that arrives later.
    this.statements = new List(statements, separator)
  }

  toString(): string {
    return this.statements.isNothing()
      ? `
end`
      : `
${new RubyIndented(this.statements)}
end`
  }
}
