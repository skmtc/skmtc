import type { Stringable } from '@skmtc/core'
import { PyBody } from '@/src/PyBody.ts'
import { PyDocstring } from '@/src/PyDocstring.ts'
import { PyIndented } from '@/src/PyIndented.ts'
import { PyList } from '@/src/PyList.ts'

/** Constructor arguments for {@link PyClassValue}. */
export type PyClassValueArgs = {
  /** The base classes: `(BaseModel)`. */
  bases: Stringable[]
  /** The text of the class docstring. */
  description?: string
  /** The statements of the body. The array is read when the class renders. */
  members: Stringable[]
  /** The text between two members: `'\n'` for fields, `'\n\n'` for methods. */
  separator?: string
}

/**
 * What a `class` renders after its name: the bases, the docstring and the
 * body.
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
  bases: PyList
  docstring: PyIndented
  body: PyBody

  constructor({ bases, description, members, separator }: PyClassValueArgs) {
    this.bases = PyList.toArguments(bases)
    this.docstring = new PyIndented(new PyDocstring(description))
    this.body = new PyBody(members, { separator })
  }

  toString(): string {
    return `(${this.bases}):
${this.docstring}
${this.body}`
  }
}
