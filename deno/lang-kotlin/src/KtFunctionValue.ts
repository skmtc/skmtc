import type { Stringable } from '@skmtc/core'
import { KtFunctionParameter, type KtFunctionParameterArgs } from './KtFunctionSignature.ts'

/** Constructor arguments for {@link KtFunctionValue}. */
export type KtFunctionValueArgs = {
  parameters: KtFunctionParameterArgs[]
  returnType?: Stringable
  body?: Stringable
}

/**
 * What a `fun` renders after its head: `(id: Long): Pet = service.getPet(id)`.
 *
 * The value half of a function definition. The `fun name` head is the
 * identifier's ({@link import('./createIdentifier.ts').createFunction}), and
 * annotations and KDoc render above it from the value's protocols, as for
 * every Kotlin definition. Abstract when it has no `body`; an expression
 * `body` renders ` = …`.
 */
export class KtFunctionValue {
  parameters: KtFunctionParameter[]
  returnType: Stringable | undefined
  body: Stringable | undefined

  constructor({ parameters, returnType, body }: KtFunctionValueArgs) {
    this.parameters = parameters.map(parameter => new KtFunctionParameter(parameter))
    this.returnType = returnType
    this.body = body
  }

  toString(): string {
    const returns = this.returnType !== undefined ? `: ${this.returnType}` : ''
    const body = this.body !== undefined ? ` = ${this.body}` : ''

    return `(${this.parameters.join(', ')})${returns}${body}`
  }
}
