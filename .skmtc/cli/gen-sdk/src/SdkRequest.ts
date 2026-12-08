import { Maybe, nothing, type OasOperationProjectionConstructorArgs } from '@skmtc/core'
import { LIB_REQUEST, SdkRequestBase, toArgsName } from './base.ts'
import type { EnrichmentSchema } from './enrichments.ts'
import { RequestPath } from './RequestPath.ts'
import { RequestSecurity } from './RequestSecurity.ts'
import { RequestBody } from './RequestBody.ts'
import { HeaderValues, QueryValues } from './RequestValues.ts'
import { ArgsParameter, OperationArgs } from './SdkArgs.ts'

/**
 * The function that returns one operation's request, not sent: the method,
 * the path with its values, the query and header parameters, the security
 * requirements and the body. It adds no base URL and no credentials,
 * and it sends nothing, so a caller can print the request, or send it its
 * own way.
 *
 * A part the operation does not have is not written: no parameter and no
 * body, no `args`; no query parameter, no `query`.
 */
export class SdkRequest extends SdkRequestBase {
  args: Maybe<ArgsParameter>
  method: string
  path: RequestPath
  query: Maybe<QueryValues>
  headers: Maybe<HeaderValues>
  security: RequestSecurity
  body: Maybe<RequestBody>

  constructor({ context, operation, settings }: OasOperationProjectionConstructorArgs<EnrichmentSchema>) {
    super({ context, operation, settings })

    const destinationPath = settings.exportPath
    const { path, query, headers, body, schema, isEmpty } = new OperationArgs({ operation })

    this.args = isEmpty ? nothing : Maybe.fromUndefined(
      new ArgsParameter({ context, destinationPath, schema, typeName: toArgsName(settings.identifier.name) }),
    )
    this.method = operation.method.toUpperCase()
    this.path = new RequestPath({
      context,
      destinationPath,
      path: operation.path,
      names: path.map(({ name }) => name),
    })
    this.query = query.length === 0
      ? nothing
      : Maybe.fromUndefined(new QueryValues({ context, destinationPath, parameters: query }))
    this.headers = headers.length === 0
      ? nothing
      : Maybe.fromUndefined(new HeaderValues({ context, destinationPath, parameters: headers }))
    this.security = new RequestSecurity({ context, destinationPath, operation })
    this.body = body.media === undefined
      ? nothing
      : Maybe.fromUndefined(new RequestBody({ context, destinationPath, media: body.media, raw: body.raw }))

    this.register({ imports: { [LIB_REQUEST]: [{ name: 'ApiRequest', type: 'type' }] } })
  }

  override toString(): string {
    return `(${this.args}): ApiRequest => ({
  method: '${this.method}',
  path: ${this.path},
  ${this.query}
  ${this.headers}
  ${this.security}
  ${this.body}
})`
  }
}
