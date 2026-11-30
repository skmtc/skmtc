import type { Stringable } from '@skmtc/core'
import { PyBody } from '@/src/PyBody.ts'
import { PyDocstring } from '@/src/PyDocstring.ts'
import { PyIndented } from '@/src/PyIndented.ts'

/** Constructor arguments for {@link PyFunctionValue}. */
export type PyFunctionValueArgs = {
  /** The parameter list: a {@link import('@/src/PyParameters.ts').PyParameters}. */
  parameters: Stringable
  /** The return annotation: `-> Pet`. */
  returnType: Stringable
  /** The text of the docstring. */
  description?: string
  /** The statements of the body. */
  statements: Stringable[]
}

/**
 * What a `def` renders after its name: the parameters, the return
 * annotation, the docstring and the body.
 *
 * ```python
 * def retrieve(self, pet_id: str) -> Pet:    # `def retrieve` is the head
 *     """Returns one pet."""
 *     return self._client.request(...)
 * ```
 *
 * The same value serves `def` and `async def`: the keyword is the
 * identifier's.
 */
export class PyFunctionValue {
  parameters: Stringable
  returnType: Stringable
  docstring: PyIndented
  body: PyBody

  constructor({ parameters, returnType, description, statements }: PyFunctionValueArgs) {
    this.parameters = parameters
    this.returnType = returnType
    this.docstring = new PyIndented(new PyDocstring(description))
    this.body = new PyBody(statements)
  }

  toString(): string {
    return `(${this.parameters}) -> ${this.returnType}:
${this.docstring}
${this.body}`
  }
}
