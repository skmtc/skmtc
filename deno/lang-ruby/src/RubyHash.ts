import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RubyIndented } from '@/src/RubyIndented.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/**
 * A hash, with one pair on each line:
 *
 * ```ruby
 * {
 *   "id" => id,
 *   "name" => name
 * }
 * ```
 *
 * A hash with no pair renders `{}`.
 */
export class RubyHash {
  pairs: List

  constructor(pairs: (Stringable | Maybe<Stringable>)[]) {
    this.pairs = new List(pairs, ',\n')
  }

  toString(): string {
    return this.pairs.isNothing()
      ? '{}'
      : `{
${new RubyIndented(this.pairs)}
}`
  }
}

/** Constructor arguments for {@link RubyPair}. */
export type RubyPairArgs = {
  /** The key as the document has it. It is written as a string literal. */
  key: string
  value: Stringable
}

/** One pair of a hash with a string key: `"shipTo" => ship_to`. */
export class RubyPair {
  key: string
  value: Stringable

  constructor({ key, value }: RubyPairArgs) {
    this.key = key
    this.value = value
  }

  toString(): string {
    return `${toStringLiteral(this.key)} => ${this.value}`
  }
}
