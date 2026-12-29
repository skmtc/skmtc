import { List } from '@skmtc/core/List'
import { type Maybe, nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core'

/** Constructor arguments for {@link PyParameters}. */
export type PyParametersArgs = {
  /** Parameters a caller can pass by position: `self`, path parameters. */
  positional?: (Stringable | Maybe<Stringable>)[]
  /** Parameters a caller must pass by name. One that is a `Nothing` is absent. */
  keywordOnly?: (Stringable | Maybe<Stringable>)[]
}

/**
 * The parameter list of a function, between its parentheses:
 * `self, pet_id: str, *, limit: int | None = None`.
 *
 * Python's `*` marker separates the parameters that a caller can pass by
 * position from the ones it must pass by name. The marker is in the list
 * only when there is a keyword-only parameter after it: a bare `*` at the
 * end is a syntax error.
 */
export class PyParameters {
  items: List

  constructor({ positional = [], keywordOnly = [] }: PyParametersArgs) {
    const named = new List(keywordOnly)

    this.items = new List([
      ...positional,
      named.isNothing() ? nothing : '*',
      ...keywordOnly
    ])
  }

  toString(): string {
    return `${this.items}`
  }
}
