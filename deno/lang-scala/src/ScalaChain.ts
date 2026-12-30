import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'

/** Constructor arguments for {@link ScalaChain}. */
export type ScalaChainArgs = {
  /** The value that the first call is made on: `client`. */
  receiver: Stringable
  /** The calls, each with its dot: `.query("limit", limit)`. */
  calls: (Stringable | Maybe<Stringable>)[]
}

/**
 * A value and the calls that are made on it, one on each line:
 *
 * ```scala
 * client
 *   .request(Method.GET, "/pets")
 *   .query("limit", limit)
 *   .as[List[Pet]]
 * ```
 *
 * Each call gives the value that the next call is made on.
 */
export class ScalaChain {
  receiver: Stringable
  calls: ScalaIndented

  constructor({ receiver, calls }: ScalaChainArgs) {
    this.receiver = receiver
    this.calls = new ScalaIndented(new List(calls, '\n'))
  }

  toString(): string {
    return `${this.receiver}
${this.calls}`
  }
}
