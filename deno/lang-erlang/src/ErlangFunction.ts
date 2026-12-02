import type { Stringable } from '@skmtc/core/dsl'
import { ErlangDoc } from '@/src/ErlangDoc.ts'
import { ErlangIndented } from '@/src/ErlangIndented.ts'
import { ErlangList, type ErlangListItem } from '@/src/ErlangList.ts'

/** One parameter of an {@link ErlangFunction}. */
export type ErlangParameter = {
  /** The variable of the parameter: `Client`. */
  name: string
  /** The type of the parameter in the spec: `api_client:client()`. */
  type: Stringable
}

/** Constructor arguments for {@link ErlangFunction}. */
export type ErlangFunctionArgs = {
  /** The name of the function: the name of its `function` identifier. */
  name: string
  /** The documentation of the function. */
  description?: string
  /** The parameters, in order. An absent one (`undefined`, `null`) is left out. */
  parameters: ErlangListItem<ErlangParameter>[]
  /** The type that the function gives, as the spec writes it. */
  result: Stringable
  /** The expressions of the body, in order. The last one is the value of the function. */
  expressions: ErlangListItem<Stringable>[]
}

/**
 * A function with one clause: its documentation, its spec and its body.
 *
 * ```erlang
 * -doc "Find a pet by its id.".
 * -spec get_pet(api_client:client(), integer()) ->
 *     {ok, pet_model:t()} | {error, api_client:error()}.
 * get_pet(Client, PetId) ->
 *     Request = …,
 *     api_client:request(Client, Request).
 * ```
 *
 * It is the value of a `function` definition. The spec and the clause both
 * write the name, so the function holds it, and the identifier renders
 * nothing. The number of parameters is the arity of the identifier.
 */
export class ErlangFunction {
  doc: ErlangDoc
  name: string
  types: ErlangList
  variables: ErlangList
  result: ErlangIndented
  body: ErlangIndented

  constructor({ name, description, parameters, result, expressions }: ErlangFunctionArgs) {
    this.doc = new ErlangDoc({ text: description })
    this.name = name
    this.types = ErlangList.toArguments(parameters.map(parameter => parameter?.type))
    this.variables = ErlangList.toArguments(parameters.map(parameter => parameter?.name))
    this.result = new ErlangIndented(result)
    this.body = new ErlangIndented(ErlangList.toSequence(expressions))
  }

  toString(): string {
    return `${this.doc}-spec ${this.name}(${this.types}) ->
${this.result}.
${this.name}(${this.variables}) ->
${this.body}.`
  }
}
