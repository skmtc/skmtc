import type { Stringable } from '@skmtc/core'
import { PyList, type PyListItem } from '@/src/PyList.ts'

/** Constructor arguments for {@link PySubscript}. */
export type PySubscriptArgs = {
  /** What is subscripted: `list`, `dict`, `Literal`, `Annotated`. */
  value: Stringable
  /** The items between the brackets, in order. */
  items: PyListItem<Stringable>[]
}

/**
 * A subscription, the form of every generic type in Python: `list[Pet]`,
 * `dict[str, int]`, `Literal["a", "b"]`, `Annotated[Cat | Dog, Field(…)]`.
 */
export class PySubscript {
  value: Stringable
  items: PyList

  constructor({ value, items }: PySubscriptArgs) {
    this.value = value
    this.items = PyList.toArguments(items)
  }

  toString(): string {
    return `${this.value}[${this.items}]`
  }
}
