import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftIndented } from '@/src/SwiftIndented.ts'
import { SwiftList, type SwiftListItem } from '@/src/SwiftList.ts'

/** Constructor arguments for {@link SwiftArgument}. */
export type SwiftArgumentArgs = {
  /** The label of the argument. With none, the argument is its value only. */
  label?: string
  value: Stringable
}

/** One argument of a call: `method: "GET"`, or `petId` for a parameter with no label. */
export class SwiftArgument {
  label: string | undefined
  value: Stringable

  constructor({ label, value }: SwiftArgumentArgs) {
    this.label = label
    this.value = value
  }

  toString(): string {
    return this.label === undefined ? `${this.value}` : `${this.label}: ${this.value}`
  }
}

/** Constructor arguments for {@link SwiftCall}. */
export type SwiftCallArgs = {
  /** What is called: a function, a method or a type (`APIRequest`). */
  callee: Stringable
  arguments: SwiftListItem<Stringable>[]
}

/**
 * A call of a function, a method or an initializer:
 * `APIRequest(method: "GET", path: "/pets")`.
 */
export class SwiftCall {
  callee: Stringable
  arguments: SwiftList

  constructor({ callee, arguments: callArguments }: SwiftCallArgs) {
    this.callee = callee
    this.arguments = SwiftList.toArguments(callArguments)
  }

  toString(): string {
    return `${this.callee}(${this.arguments})`
  }
}

/** Constructor arguments for {@link SwiftChain}. */
export type SwiftChainArgs = {
  /** The value that the first call is made on. */
  receiver: Stringable
  /** The calls, in order: each is made on the result of the one before it. */
  calls: SwiftListItem<Stringable>[]
}

/**
 * A value and the calls that are made on it, one on each line:
 *
 * ```swift
 * APIRequest(method: "GET", path: "/pets")
 *     .query("limit", limit)
 *     .header("X-Request-Id", xRequestId)
 * ```
 *
 * With no call it is the value only.
 */
export class SwiftChain {
  receiver: Stringable
  calls: SwiftList<SwiftChainedCall>
  indentedCalls: SwiftIndented

  constructor({ receiver, calls }: SwiftChainArgs) {
    this.receiver = receiver

    this.calls = SwiftList.toLines(
      calls
        .filter((call): call is Stringable => call !== undefined && call !== null)
        .map(call => new SwiftChainedCall(call))
    )

    this.indentedCalls = new SwiftIndented(this.calls)
  }

  toString(): string {
    return this.calls.values.length === 0
      ? `${this.receiver}`
      : `${this.receiver}
${this.indentedCalls}`
  }
}

/** One call of a chain, with the dot before it: `.query("limit", limit)`. */
export class SwiftChainedCall {
  call: Stringable

  constructor(call: Stringable) {
    this.call = call
  }

  toString(): string {
    return `.${this.call}`
  }
}
