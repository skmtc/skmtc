import { List } from '@skmtc/core/List'
import { isNothing, type Maybe, nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftIndented } from '@/src/SwiftIndented.ts'

/** Constructor arguments for {@link SwiftArgument}. */
export type SwiftArgumentArgs = {
  /** The label of the argument. With `nothing`, the argument is its value only. */
  label: Maybe<Stringable>
  value: Stringable
}

/** One argument of a call: `method: "GET"`, or `petId` for a parameter with no label. */
export class SwiftArgument {
  label: Maybe<SwiftArgumentLabel>
  value: Stringable

  constructor({ label, value }: SwiftArgumentArgs) {
    this.label = label.map(name => new SwiftArgumentLabel(name))
    this.value = value
  }

  toString(): string {
    return `${this.label}${this.value}`
  }
}

/** The label of an argument, with the space after it: `method: `. */
export class SwiftArgumentLabel {
  name: Stringable

  constructor(name: Stringable) {
    this.name = name
  }

  toString(): string {
    return `${this.name}: `
  }
}

/** Constructor arguments for {@link SwiftCall}. */
export type SwiftCallArgs = {
  /** What is called: a function, a method or a type (`APIRequest`). */
  callee: Stringable
  arguments: (Stringable | Maybe<Stringable>)[]
}

/**
 * A call of a function, a method or an initializer:
 * `APIRequest(method: "GET", path: "/pets")`.
 */
export class SwiftCall {
  callee: Stringable
  arguments: List

  constructor({ callee, arguments: callArguments }: SwiftCallArgs) {
    this.callee = callee
    this.arguments = new List(callArguments)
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
  calls: (Stringable | Maybe<Stringable>)[]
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
  calls: List<SwiftChainedCall>
  indentedCalls: SwiftIndented

  constructor({ receiver, calls }: SwiftChainArgs) {
    this.receiver = receiver

    this.calls = new List(
      calls.map(call => (isNothing(call) ? nothing : new SwiftChainedCall(call)))
    , '\n')

    this.indentedCalls = new SwiftIndented(this.calls)
  }

  toString(): string {
    return this.calls.isNothing()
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
