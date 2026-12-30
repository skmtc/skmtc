import type { Stringable } from '@skmtc/core'
import type { Maybe } from '@skmtc/core/Nothing'
import { KtAssignedValue, KtTypeAnnotation } from './KtClauses.ts'
import { KtFunctionParameter, type KtFunctionParameterArgs } from './KtFunctionSignature.ts'

/** Constructor arguments for {@link KtFunctionValue}. */
export type KtFunctionValueArgs = {
  parameters: KtFunctionParameterArgs[]
  returnType: Maybe<Stringable>
  body: Maybe<Stringable>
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
  /** What follows the parameters: `: Pet`. */
  returnType: Maybe<KtTypeAnnotation>
  /** The expression body: ` = service.getPet(id)`. */
  body: Maybe<KtAssignedValue>

  constructor({ parameters, returnType, body }: KtFunctionValueArgs) {
    this.parameters = parameters.map(parameter => new KtFunctionParameter(parameter))
    this.returnType = returnType.map(type => new KtTypeAnnotation(type))
    this.body = body.map(value => new KtAssignedValue(value))
  }

  toString(): string {
    return `(${this.parameters.join(', ')})${this.returnType}${this.body}`
  }
}
