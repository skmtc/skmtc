import { type GenerateContextType, OasObject, type OasOperation, type OasParameter } from '@skmtc/core'
import { TsProjection } from '@skmtc/gen-typescript'
import { TsSnippet } from '@skmtc/lang-typescript'
import { ARGS, BODY_ARG, HEADER_ARGS, PATH_ARGS, QUERY_ARGS } from './base.ts'
import { type BodyMedia, OperationBody } from './OperationBody.ts'

/**
 * OpenAPI: the definition of a header parameter with one of these names is
 * ignored. The security requirements give `Authorization`, and the body and
 * the response give the other two.
 */
const ignoredHeaders = ['accept', 'content-type', 'authorization']

/** The parameters of one location, as an object with a property for each. */
const toGroup = (parameters: OasParameter[]): OasObject =>
  parameters.reduce<OasObject>(
    (group, parameter) =>
      group.addProperty({ name: parameter.name, schema: parameter.toSchema(), required: parameter.required }),
    OasObject.empty(),
  )

/** Arguments for {@link OperationArgs}. */
type OperationArgsArgs = {
  operation: OasOperation
}

/**
 * What the document says a caller gives an operation: its path parameters,
 * its query parameters, its header parameters and its body. Each is a
 * property of one object, and a kind that the operation does not have is
 * left out.
 */
export class OperationArgs {
  path: OasParameter[]
  query: OasParameter[]
  headers: OasParameter[]
  /** The media type of the body in `args`. `undefined` when `args` has no body. */
  body: BodyMedia | undefined
  schema: OasObject
  /** Whether the operation takes nothing: no parameter and no body. */
  isEmpty: boolean

  constructor({ operation }: OperationArgsArgs) {
    this.path = operation.toParams(['path'])
    this.query = operation.toParams(['query'])
    this.headers = operation.toParams(['header']).filter(({ name }) => !ignoredHeaders.includes(name.toLowerCase()))

    const groups = [
      { name: PATH_ARGS, parameters: this.path },
      { name: QUERY_ARGS, parameters: this.query },
      { name: HEADER_ARGS, parameters: this.headers },
    ].filter(({ parameters }) => parameters.length > 0)
    const parameters = groups.reduce<OasObject>(
      (schema, group) => schema.addProperty({ name: group.name, schema: toGroup(group.parameters), required: true }),
      OasObject.empty(),
    )
    const body = new OperationBody({ operation })

    // A body with no schema has no type to give `args`, so it is not sent.
    this.body = body.schema === undefined ? undefined : body.media
    this.schema = parameters.addProperty({ name: BODY_ARG, schema: body.schema, required: body.required })
    this.isEmpty = this.body === undefined && groups.length === 0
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
