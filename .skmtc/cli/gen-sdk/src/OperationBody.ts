import { Maybe, OasObject, type OasOperation, type OasRef, type OasSchema, OasString, OasUnknown } from '@skmtc/core'
import { match, P } from 'ts-pattern'

/** How the SDK encodes a body of one media type. */
export type BodyKind = 'json' | 'form' | 'multipart' | 'raw'

/** One media type of a body, and how the SDK encodes it. */
export type BodyMedia = {
  mediaType: string
  kind: BodyKind
}

/** The kind of one media type, or `undefined` when the SDK cannot encode it. */
const toBodyKind = (mediaType: string): BodyKind | undefined =>
  match(mediaType.toLowerCase())
    .returnType<BodyKind | undefined>()
    .with(P.when((type) => /^application\/(.+\+)?json$/.test(type)), () => 'json')
    .with('application/x-www-form-urlencoded', () => 'form')
    .with('multipart/form-data', () => 'multipart')
    .with('application/octet-stream', P.string.startsWith('text/'), () => 'raw')
    .otherwise(() => undefined)

/** Arguments for {@link OperationBody}. */
type OperationBodyArgs = {
  operation: OasOperation
}

/**
 * The body that the SDK sends for an operation. A body can have several
 * media types, and the SDK sends one: the first JSON type, else the first
 * type it can encode. A caller that wants another type replaces `body` in
 * the request it gets, with one of the base file's body functions.
 */
export class OperationBody {
  /** Whether the SDK can send the operation: it has no body, or its body has a media type the SDK can encode. */
  supported: boolean
  /** The media type the SDK sends. `undefined` when the operation has no body. */
  media: BodyMedia | undefined
  required: boolean
  /**
   * The schema of that media type. `undefined` only when the operation has
   * no body. An `application/octet-stream` body is bytes, whatever the
   * document says. Where the document gives no schema, a text body is
   * bytes, a JSON body is any value, and a form is an object of any values.
   */
  schema: OasSchema | OasRef<'schema'> | undefined

  constructor({ operation }: OperationBodyArgs) {
    const requestBody = operation.requestBody?.resolve()
    const known = Object.keys(requestBody?.content ?? {}).flatMap((mediaType) => {
      const kind = toBodyKind(mediaType)

      return kind === undefined ? [] : [{ mediaType, kind }]
    })

    this.media = known.find(({ kind }) => kind === 'json') ?? known.at(0)
    this.supported = requestBody === undefined || this.media !== undefined
    this.required = requestBody?.required === true
    const bytes = new OasString({ ...OasString.filler, format: Maybe.fromUndefined('binary') })
    const given = this.media === undefined ? undefined : requestBody?.toSchema(this.media.mediaType)

    this.schema = match(this.media)
      .with(undefined, () => undefined)
      .with(
        { kind: 'raw', mediaType: P.when((type) => type.toLowerCase() === 'application/octet-stream') },
        () => bytes,
      )
      .with({ kind: 'raw' }, () => given ?? bytes)
      .with({ kind: 'json' }, () => given ?? new OasUnknown(OasUnknown.filler))
      .otherwise(() => given ?? new OasObject({ ...OasObject.filler, additionalProperties: true }))
  }
}
