import type { Stringable } from '@skmtc/core'
import { PyList, type PyListItem } from '@/src/PyList.ts'

/** Constructor arguments for {@link PyParameters}. */
export type PyParametersArgs = {
  /** Parameters a caller can pass by position: `self`, path parameters. */
  positional?: PyListItem<Stringable>[]
  /** Parameters a caller must pass by name. One that is `undefined` or `null` is absent. */
  keywordOnly?: PyListItem<Stringable>[]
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
  items: PyList

  constructor({ positional = [], keywordOnly = [] }: PyParametersArgs) {
    const named = PyList.toArguments(keywordOnly)

    this.items = PyList.toArguments([
      ...positional,
      named.values.length === 0 ? undefined : '*',
      ...named.values
    ])
  }

  toString(): string {
    return `${this.items}`
  }
}
