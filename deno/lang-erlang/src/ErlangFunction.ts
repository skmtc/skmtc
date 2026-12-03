import type { Stringable } from '@skmtc/core/Stringable'
import { createFunction } from '@/src/createIdentifier.ts'
import { ErlangDoc } from '@/src/ErlangDoc.ts'
import type { ErlangIdentifier } from '@/src/ErlangIdentifier.ts'
import { ErlangIndented } from '@/src/ErlangIndented.ts'
import { ErlangList, type ErlangListItem } from '@/src/ErlangList.ts'

/** One parameter of an {@link ErlangFunction}. */
export type ErlangParameterArgs = {
  /** The variable of the parameter: `Client`. */
  name: Stringable
  /** The type of the parameter: `api_client:client()`. */
  type: Stringable
}

/** One parameter, as the `when` part of a spec gives its type: `Client :: api_client:client()`. */
export class ErlangParameter {
  name: Stringable
  type: Stringable

  constructor({ name, type }: ErlangParameterArgs) {
    this.name = name
    this.type = type
  }

  toString(): string {
    return `${this.name} :: ${this.type}`
  }
}

/** Constructor arguments for {@link ErlangFunction}. */
export type ErlangFunctionArgs = {
  /** The name of the function. */
  name: string
  /** The documentation of the function: text, or a producer of it. */
  description?: Stringable
  /** The parameters, in order: one or more. An absent one (`undefined`, `null`) is left out. */
  parameters: ErlangListItem<ErlangParameter>[]
  /** The type that the function gives, as the spec writes it. */
  result: Stringable
  /** The expressions of the body, in order. The last one is the value of the function. */
  expressions: ErlangListItem<Stringable>[]
  /** Whether the module exports the function. Defaults to `true`. */
  exported?: boolean
}

/**
 * A function with one clause: its documentation, its spec and its body.
 *
 * ```erlang
 * -doc "Find a pet by its id.".
 * -spec get_pet(Client, Params) ->
 *     {ok, pet_model:t()} | {error, api_client:error()}
 * when
 *     Client :: api_client:client(),
 *     Params :: get_pet_params().
 * get_pet(Client, Params) ->
 *     Request = …,
 *     api_client:request(Client, Request).
 * ```
 *
 * The spec names each argument as the clause does, and gives the types in
 * its `when` part.
 *
 * It is the value of a `function` definition. The spec and the clause both
 * write the name, so the function holds it, and its `identifier` renders
 * nothing. Register the function under that identifier: it has the name
 * and the number of parameters, which is how Erlang knows a function.
 */
export class ErlangFunction {
  identifier: ErlangIdentifier
  doc: ErlangDoc
  name: string
  variables: ErlangList
  result: ErlangIndented
  types: ErlangIndented
  body: ErlangIndented

  constructor({
    name,
    description,
    parameters,
    result,
    expressions,
    exported,
  }: ErlangFunctionArgs) {
    const types = ErlangList.toSequence(parameters)

    this.identifier = createFunction(name, { arity: types.values.length, exported })
    this.doc = new ErlangDoc({ text: description })
    this.name = name
    this.variables = ErlangList.toArguments(types.values.map((parameter) => parameter.name))
    this.result = new ErlangIndented(result)
    this.types = new ErlangIndented(types)
    this.body = new ErlangIndented(ErlangList.toSequence(expressions))
  }

  toString(): string {
    return `${this.doc}-spec ${this.name}(${this.variables}) ->
${this.result}
when
${this.types}.
${this.name}(${this.variables}) ->
${this.body}.`
  }
}
