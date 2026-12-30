import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core'
import { PyBody } from '@/src/PyBody.ts'

/** Constructor arguments for {@link PyFunctionValue}. */
export type PyFunctionValueArgs = {
  /** The parameter list: a {@link import('@/src/PyParameters.ts').PyParameters}. */
  parameters: Stringable
  /** The return annotation: `-> Pet`. */
  returnType: Stringable
  /** The text of the docstring, or `nothing` for a function with none. */
  description: Maybe<Stringable>
  /** The statements of the body. One that is a `Nothing` is absent. */
  statements: (Stringable | Maybe<Stringable>)[]
}

/**
 * What a `def` renders after its name: the parameters, the return
 * annotation and the body.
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
  body: PyBody

  constructor({ parameters, returnType, description, statements }: PyFunctionValueArgs) {
    this.parameters = parameters
    this.returnType = returnType
    this.body = new PyBody(statements, { description })
  }

  toString(): string {
    return `(${this.parameters}) -> ${this.returnType}:
${this.body}`
  }
}
