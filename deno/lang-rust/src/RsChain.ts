import type { Stringable } from '@skmtc/core/Stringable'
import { RsIndented } from '@/src/RsIndented.ts'
import { RsList, type RsListItem } from '@/src/RsList.ts'

/** Constructor arguments for {@link RsChain}. */
export type RsChainArgs = {
  /** The value that the first call is made on: `self.client`. */
  receiver: Stringable
  /** What follows the receiver, each with its leading dot: `.send()`, `.await`. */
  links: RsListItem<Stringable>[]
}

/**
 * A chain of calls on one value, with one call on each line, as `rustfmt`
 * writes a chain that does not fit one line:
 *
 * ```rust
 * self.client
 *     .request("GET", "/pets")
 *     .query(&query)
 *     .fetch()
 *     .await
 * ```
 *
 * It has no semicolon: as the last expression of a function, it is the
 * value that the function returns.
 */
export class RsChain {
  receiver: Stringable
  links: RsIndented

  constructor({ receiver, links }: RsChainArgs) {
    this.receiver = receiver
    this.links = new RsIndented(RsList.toLines(links))
  }

  toString(): string {
    return `${this.receiver}
${this.links}`
  }
}

/**
 * The link of a chain that waits for a future: `.await`. It follows the
 * call of an async function.
 */
export class RsAwait {
  toString(): string {
    return '.await'
  }
}
