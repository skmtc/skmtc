import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core'
import { PyBody } from '@/src/PyBody.ts'

/** Constructor arguments for {@link PyClassValue}. */
export type PyClassValueArgs = {
  /** The base classes: `(BaseModel)`. */
  bases: Stringable[]
  /** The text of the class docstring, or `nothing` for a class with none. */
  description: Maybe<Stringable>
  /**
   * The statements of the body. The array is read when the class renders,
   * and a member that is a `Nothing` is absent.
   */
  members: (Stringable | Maybe<Stringable>)[]
  /** The text between two members: `'\n'` for fields, `'\n\n'` for methods. */
  separator?: string
}

/**
 * What a `class` renders after its name: the bases and the body.
 *
 * ```python
 * class Pet(BaseModel):          # `class Pet` is the identifier's head
 *     """A pet in the store."""
 *     id: int
 *     name: str
 * ```
 *
 * A projection of kind `class` holds one and renders it in `toString()`.
 */
export class PyClassValue {
  bases: List
  body: PyBody

  constructor({ bases, description, members, separator }: PyClassValueArgs) {
    this.bases = new List(bases)
    this.body = new PyBody(members, { description, separator })
  }

  toString(): string {
    return `(${this.bases}):
${this.body}`
  }
}
