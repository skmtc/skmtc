import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RubyBody } from '@/src/RubyBody.ts'

/**
 * A block of several lines, which a call takes after its arguments:
 *
 * ```ruby
 * Data.define(:id, :name) do
 *   def to_h
 *     { "id" => id, "name" => name }
 *   end
 * end
 * ```
 *
 * It renders from `do` to `end`, with a blank line between two
 * statements.
 */
export class RubyDoBlock {
  body: RubyBody

  constructor(statements: (Stringable | Maybe<Stringable>)[]) {
    this.body = new RubyBody(statements)
  }

  toString(): string {
    return `do${this.body}`
  }
}
