import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core'

/** Constructor arguments for {@link PySubscript}. */
export type PySubscriptArgs = {
  /** What is subscripted: `list`, `dict`, `Literal`, `Annotated`. */
  value: Stringable
  /** The items between the brackets, in order. */
  items: (Stringable | Maybe<Stringable>)[]
}

/**
 * A subscription, the form of every generic type in Python: `list[Pet]`,
 * `dict[str, int]`, `Literal["a", "b"]`, `Annotated[Cat | Dog, Field(…)]`.
 */
export class PySubscript {
  value: Stringable
  items: List

  constructor({ value, items }: PySubscriptArgs) {
    this.value = value
    this.items = new List(items)
  }

  toString(): string {
    return `${this.value}[${this.items}]`
  }
}
