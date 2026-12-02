import type { Stringable } from '@skmtc/core/Stringable'
import { JavaIndented } from '@/src/JavaIndented.ts'
import { JavaList, type JavaListItem } from '@/src/JavaList.ts'

/** Arguments for {@link JavaChain}. */
export type JavaChainArgs = {
  /** The value that the first call is made on: `new ApiRequest("GET", "/pets")`. */
  receiver: Stringable
  /** Each call, from its dot: `.query("limit", limit)`. */
  calls: JavaListItem<Stringable>[]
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
  calls: JavaListItem<Stringable>[]

  constructor({ receiver, calls }: JavaChainArgs) {
    this.receiver = receiver
    this.calls = calls
  }

  toString(): string {
    const calls = JavaList.toLines(this.calls)

    return calls.values.length === 0
      ? `${this.receiver}`
      : `${this.receiver}
${new JavaIndented(new JavaIndented(calls))}`
  }
}
