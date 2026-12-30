import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { JavaIndented } from '@/src/JavaIndented.ts'

/** Arguments for {@link JavaChain}. */
export type JavaChainArgs = {
  /** The value that the first call is made on: `new ApiRequest("GET", "/pets")`. */
  receiver: Stringable
  /** Each call, from its dot: `.query("limit", limit)`. */
  calls: (Stringable | Maybe<Stringable>)[]
}

/**
 * A value with a chain of calls on it, one call on each line.
 *
 * ```java
 * new ApiRequest("GET", "/pets/{petId}")
 *     .path("petId", petId)
 *     .query("expand", expand)
 * ```
 *
 * A line that continues a statement is two levels deeper, as
 * `google-java-format` writes it. With no call it renders the receiver
 * only. It reads its calls when it renders.
 */
export class JavaChain {
  receiver: Stringable
  calls: List
  /** The lines of the calls, two levels deeper than the receiver. */
  lines: JavaIndented

  constructor({ receiver, calls }: JavaChainArgs) {
    this.receiver = receiver
    this.calls = new List(calls, '\n')
    this.lines = new JavaIndented(new JavaIndented(this.calls))
  }

  toString(): string {
    return this.calls.isNothing()
      ? `${this.receiver}`
      : `${this.receiver}
${this.lines}`
  }
}
