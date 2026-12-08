import {
  type GenerateContextType,
  type OasOperationProjectionConstructorArgs,
  type OasRef,
  type OasSchema,
  OasVoid,
} from '@skmtc/core'
import { ZodProjection } from '@skmtc/gen-zod'
import { List, type ListParams, TsSnippet } from '@skmtc/lang-typescript'
import { ARGS, LIB_REQUEST, SdkCallBase, toResponseName } from './base.ts'
import type { EnrichmentSchema } from './enrichments.ts'
import type { ArgsParameter } from './SdkArgs.ts'
import { SdkRequest } from './SdkRequest.ts'

/** Arguments for {@link ClientParameter}. */
type ClientParameterArgs = {
  context: GenerateContextType
  destinationPath: string
}

/** `client: ApiClient`: where the request is sent. */
export class ClientParameter extends TsSnippet {
  constructor({ context, destinationPath }: ClientParameterArgs) {
    super({ context })

    this.register({ imports: { [LIB_REQUEST]: [{ name: 'ApiClient', type: 'type' }] }, destinationPath })
  }

  override toString(): string {
    return 'client: ApiClient'
  }
}

/** Arguments for {@link ResponseRead}. */
type ResponseReadArgs = {
  context: GenerateContextType
  destinationPath: string
  schema: OasSchema | OasRef<'schema'>
  /** The name of the schema when the document does not name it. */
  fallbackName: string
}

/** `return <schema>.parse(await readJson(response))`: the response, as its gen-zod schema accepts it. */
export class ResponseRead extends TsSnippet {
  /** The gen-zod schema of the response. */
  schemaName: string

  constructor({ context, destinationPath, schema, fallbackName }: ResponseReadArgs) {
    super({ context })

    this.schemaName = context.insertNormalizedModel(ZodProjection, {
      schema,
      fallbackName,
      destinationPath,
    }).identifier.name

    this.register({ imports: { [LIB_REQUEST]: ['readJson'] }, destinationPath })
  }

  override toString(): string {
    return `return ${this.schemaName}.parse(await readJson(response))`
  }
}

/** Arguments for {@link ResponseVoid}. */
type ResponseVoidArgs = {
  context: GenerateContextType
  destinationPath: string
}

/** `await readNothing(response)`: the document gives the response no schema, so only its status is checked. */
export class ResponseVoid extends TsSnippet {
  constructor({ context, destinationPath }: ResponseVoidArgs) {
    super({ context })

    this.register({ imports: { [LIB_REQUEST]: ['readNothing'] }, destinationPath })
  }

  override toString(): string {
    return 'await readNothing(response)'
  }
}

/**
 * The function that sends one operation's request and reads its response.
 * The request is the operation's request function, built with the client's
 * base URL and credentials. A status that is not 2xx, and a response its
 * schema refuses, each throw.
 */
export class SdkCall extends SdkCallBase {
  parameters: ListParams<ClientParameter | ArgsParameter>
  /** The operation's request function. */
  requestName: string
  /** Whether the request function takes `args`. */
  hasArgs: boolean
  response: ResponseRead | ResponseVoid

  constructor({ context, operation, settings }: OasOperationProjectionConstructorArgs<EnrichmentSchema>) {
    super({ context, operation, settings })

    const destinationPath = settings.exportPath
    const request = this.insertOperation(SdkRequest, operation)
    const args = request.definition.value.args.toJSON()
    const schema = operation.toSuccessResponse()?.resolve().toSchema()

    this.parameters = List.toParams([new ClientParameter({ context, destinationPath }), args])
    this.requestName = request.toName()
    this.hasArgs = args !== undefined
    this.response = schema === undefined || schema instanceof OasVoid
      ? new ResponseVoid({ context, destinationPath })
      : new ResponseRead({
        context,
        destinationPath,
        schema,
        fallbackName: toResponseName(settings.identifier.name),
      })

    this.register({ imports: { [LIB_REQUEST]: ['buildRequest', 'sendRequest'] } })
  }

  override toString(): string {
    return `async ${this.parameters} => {
  const response = await sendRequest(buildRequest(client, ${this.requestName}(${this.hasArgs ? ARGS : ''})))

  ${this.response}
}`
  }
}
