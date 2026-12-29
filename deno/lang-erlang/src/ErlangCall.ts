import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link ErlangCall}. */
export type ErlangCallArgs = {
  /** The name of the function: `from_json`. */
  function: string
  /** The arguments, in order. An absent one (a `Nothing`) is left out. */
  arguments: (Stringable | Maybe<Stringable>)[]
}

/** A call of a function of the module itself: `from_json(Value)`. */
export class ErlangCall {
  function: string
  arguments: List

  constructor({ function: name, arguments: items }: ErlangCallArgs) {
    this.function = name
    this.arguments = new List(items)
  }

  toString(): string {
    return `${this.function}(${this.arguments})`
  }
}

/** Constructor arguments for {@link ErlangRemoteCall}. */
export type ErlangRemoteCallArgs = ErlangCallArgs & {
  /** The module that has the function: `pet_model`. */
  module: string
}

/**
 * A call of a function of another module: `pet_model:from_json(Value)`,
 * `api_client:request(Client, Request)`.
 */
export class ErlangRemoteCall {
  module: string
  function: string
  arguments: List

  constructor({ module, function: name, arguments: items }: ErlangRemoteCallArgs) {
    this.module = module
    this.function = name
    this.arguments = new List(items)
  }

  toString(): string {
    return `${this.module}:${this.function}(${this.arguments})`
  }
}
