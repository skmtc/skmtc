import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ScalaIndented } from '@/src/ScalaIndented.ts'

/** Constructor arguments for {@link ScalaMethod}. */
export type ScalaMethodArgs = {
  /** Each is a {@link import('@/src/ScalaParameter.ts').ScalaParameter}. */
  parameters: (Stringable | Maybe<Stringable>)[]
  /** The type of the value that the method gives. */
  result: Stringable
  /** The expression that the method gives. */
  body: Stringable
}

/**
 * What a method renders after its name: the parameters, the type of the
 * result and the body.
 *
 * ```scala
 * (
 *   petId: Long
 * ): Request[Either[ApiError, Pet]] =
 *   client.request( … )
 * ```
 *
 * It is the value of a `def` definition, whose identifier renders
 * `def getApiPetsPetId`.
 */
export class ScalaMethod {
  parameters: ScalaParameters
  result: Stringable
  body: ScalaIndented

  constructor({ parameters, result, body }: ScalaMethodArgs) {
    this.parameters = new ScalaParameters(parameters)
    this.result = result
    this.body = new ScalaIndented(body)
  }

  toString(): string {
    return `${this.parameters}: ${this.result} =
${this.body}`
  }
}

/**
 * The parameters of a method, in their parentheses: one on each line, or
 * `()` for none.
 */
export class ScalaParameters {
  parameters: List
  /** The parameters, one level deeper than the parentheses. */
  indented: ScalaIndented

  constructor(parameters: (Stringable | Maybe<Stringable>)[]) {
    this.parameters = new List(parameters, ',\n')
    this.indented = new ScalaIndented(this.parameters)
  }

  toString(): string {
    return this.parameters.isNothing() ? '()' : `(
${this.indented}
)`
  }
}
