import { List } from '@skmtc/core/List'
import { type Maybe, nothing, Present } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { CsIndented } from '@/src/CsIndented.ts'

/** Constructor arguments for {@link CsCallChain}. */
export type CsCallChainArgs = {
  /** The value that the first call is made on: `new ApiRequest(…)`. */
  target: Stringable
  /** Each call, with its dot: `.WithQuery("limit", limit)`. */
  calls: (Stringable | Maybe<Stringable>)[]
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
  body: Maybe<CsCalls>

  constructor({ target, calls }: CsCallChainArgs) {
    const lines = new List(calls, '\n')

    this.target = target
    this.body = lines.isNothing() ? nothing : new Present(new CsCalls(lines))
  }

  toString(): string {
    return `${this.target}${this.body}`
  }
}

/** The calls of a chain, below its target and one level deeper. */
class CsCalls {
  lines: CsIndented

  constructor(lines: Stringable) {
    this.lines = new CsIndented(lines)
  }

  toString(): string {
    return `
${this.lines}`
  }
}
