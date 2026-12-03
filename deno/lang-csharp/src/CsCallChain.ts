import type { Stringable } from '@skmtc/core/Stringable'
import { CsIndented } from '@/src/CsIndented.ts'
import { CsList, type CsListItem } from '@/src/CsList.ts'

/** Constructor arguments for {@link CsCallChain}. */
export type CsCallChainArgs = {
  /** The value that the first call is made on: `new ApiRequest(…)`. */
  target: Stringable
  /** Each call, with its dot: `.WithQuery("limit", limit)`. */
  calls: CsListItem<Stringable>[]
}

/**
 * A value and the calls that are made on it, each on a line of its own,
 * one level deeper:
 *
 * ```csharp
 * new ApiRequest(HttpMethod.Get, "/pets")
 *     .WithQuery("limit", limit)
 *     .WithHeader("X-Request-Id", xRequestId)
 * ```
 *
 * With no calls it is the value.
 */
export class CsCallChain {
  target: Stringable
  /** The calls, one level deeper. `undefined` when the chain has none. */
  body: CsIndented | undefined

  constructor({ target, calls }: CsCallChainArgs) {
    const lines = CsList.toLines(calls)

    this.target = target
    this.body = lines.values.length === 0 ? undefined : new CsIndented(lines)
  }

  toString(): string {
    return this.body === undefined
      ? `${this.target}`
      : `${this.target}
${this.body}`
  }
}
