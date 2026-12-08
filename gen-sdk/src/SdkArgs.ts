import type { GenerateContextType, OasObject, OasOperation } from '@skmtc/core'
import { TsProjection } from '@skmtc/gen-typescript'
import { TsSnippet } from '@skmtc/lang-typescript'
import { ARGS } from './base.ts'

/** Arguments for {@link OperationArgs}. */
type OperationArgsArgs = {
  operation: OasOperation
}

/**
 * What the document says a caller gives an operation: its path, query and
 * header parameters as one object, with the JSON body as the property
 * `body`.
 */
export class OperationArgs {
  schema: OasObject
  hasBody: boolean
  /** Whether the operation takes nothing: no parameter and no body. */
  isEmpty: boolean

  constructor({ operation }: OperationArgsArgs) {
    const parameters = operation.toParametersObject()
    const withBody = operation.toRequestBody(({ schema, requestBody }) =>
      parameters.addProperty({ name: 'body', schema, required: requestBody.required === true })
    )

    this.schema = withBody ?? parameters
    this.hasBody = withBody !== undefined
    this.isEmpty = withBody === undefined && operation.toParams().length === 0
  }
}

/** Arguments for {@link ArgsParameter}. */
type ArgsParameterArgs = {
  context: GenerateContextType
  /** The file of the function that takes the argument. The type is written into it. */
  destinationPath: string
  schema: OasObject
  /** The name of the type. */
  typeName: string
}

/** `args: CreateApiAccountsAccountIdD1DatabaseRequestArgs`: the one argument of a request function. */
export class ArgsParameter extends TsSnippet {
  /** The gen-typescript type of the argument. */
  typeName: string

  constructor({ context, destinationPath, schema, typeName }: ArgsParameterArgs) {
    super({ context })

    this.typeName = context.insertNormalizedModel(TsProjection, {
      schema,
      fallbackName: typeName,
      destinationPath,
    }).identifier.name
  }

  override toString(): string {
    return `${ARGS}: ${this.typeName}`
  }
}
