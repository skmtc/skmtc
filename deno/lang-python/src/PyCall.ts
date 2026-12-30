import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core'

/** Constructor arguments for {@link PyCall}. */
export type PyCallArgs = {
  /** What is called: `Field`, `self._client.request`. */
  callee: Stringable
  /** The arguments, in order. An absent argument is left out. */
  args: (Stringable | Maybe<Stringable>)[]
}

/**
 * A call: `Field(alias="petId")`, `self._client.request("get", "/pets")`.
 *
 * A keyword argument is a {@link PyKeywordArgument} in `args`.
 */
export class PyCall {
  callee: Stringable
  args: List

  constructor({ callee, args }: PyCallArgs) {
    this.callee = callee
    this.args = new List(args)
  }

  toString(): string {
    return `${this.callee}(${this.args})`
  }
}

/** Constructor arguments for {@link PyKeywordArgument}. */
export type PyKeywordArgumentArgs = {
  name: string
  value: Stringable
}

/** A keyword argument of a call: `alias="petId"`, `cast_to=Pet`. */
export class PyKeywordArgument {
  name: string
  value: Stringable

  constructor({ name, value }: PyKeywordArgumentArgs) {
    this.name = name
    this.value = value
  }

  toString(): string {
    return `${this.name}=${this.value}`
  }
}
