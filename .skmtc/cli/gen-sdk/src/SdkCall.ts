import { Maybe, nothing, type OasOperationProjectionConstructorArgs, OasVoid } from '@skmtc/core'
import { ZodProjection } from '@skmtc/gen-zod'
import { ARGS, LIB_REQUEST, SdkCallBase, toResponseName } from './base.ts'
import type { EnrichmentSchema } from './enrichments.ts'
import { SdkRequest } from './SdkRequest.ts'

/**
 * The function that sends one operation's request and reads its response.
 * The request is the operation's request function, built with the client's
 * base URL and credentials. A status that is not 2xx, and a response its
 * schema refuses, each throw.
 */
export class SdkCall extends SdkCallBase {
  /** The type of `args`, as the request function takes it. `nothing` when it takes none. */
  argsType: Maybe<string>
  /** The operation's request function. */
  requestName: string
  /**
   * The gen-zod schema of the response. `nothing` when the document gives
   * the response no schema: then only its status is checked.
   */
  responseSchema: Maybe<string>

  constructor({ context, operation, settings }: OasOperationProjectionConstructorArgs<EnrichmentSchema>) {
    super({ context, operation, settings })

    const request = this.insertOperation(SdkRequest, operation)
    const schema = operation.toSuccessResponse()?.resolve().toSchema()

    this.argsType = request.definition.value.argsType
    this.requestName = request.toName()
    this.responseSchema = schema === undefined || schema instanceof OasVoid ? nothing : Maybe.fromUndefined(
      context.insertNormalizedModel(ZodProjection, {
        schema,
        fallbackName: toResponseName(settings.identifier.name),
        destinationPath: settings.exportPath,
      }).identifier.name,
    )

    this.register({
      imports: {
        [LIB_REQUEST]: [
          { name: 'ApiClient', type: 'type' },
          this.responseSchema.isNothing() ? 'readNothing' : 'readJson',
          'buildRequest',
          'sendRequest',
        ],
      },
    })
  }

  override toString(): string {
    const read = this.responseSchema.map((schema) => `return ${schema}.parse(await readJson(response))`)

    return `async (client: ApiClient${this.argsType.map((type) => `, ${ARGS}: ${type}`)}) => {
  const response = await sendRequest(buildRequest(client, ${this.requestName}(${this.argsType.map(() => ARGS)})))

  ${read.valueOr('await readNothing(response)')}
}`
  }
}
