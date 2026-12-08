import {
  Maybe,
  OasObject,
  type OasOperation,
  type OasRef,
  type OasRequestBody,
  type OasSchema,
  OasString,
  OasUnion,
  OasUnknown,
} from '@skmtc/core'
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

/** Arguments for {@link BodyMediaTypes} and {@link OperationBody}. */
type OperationBodyArgs = {
  operation: OasOperation
}

/**
 * The media types of an operation's body that the SDK can encode, in
 * declared order. It reads the names of the media types and no schema, so
 * an entry can ask it which operations it supports.
 */
export class BodyMediaTypes {
  /** `undefined` when the operation has no body. */
  requestBody: OasRequestBody | undefined
  mediaTypes: BodyMedia[]
  /** The media type the SDK sends: the first JSON type, else the first. `undefined` when there is none. */
  sent: BodyMedia | undefined
  /**
   * The raw media type that the SDK sends bytes as, when `sent` is not raw
   * and the body has one. `undefined` otherwise.
   */
  raw: BodyMedia | undefined
  /** Whether the SDK can send the operation: it has no body, or its body has a media type the SDK can encode. */
  supported: boolean

  constructor({ operation }: OperationBodyArgs) {
    this.requestBody = operation.requestBody?.resolve()
    this.mediaTypes = Object.keys(this.requestBody?.content ?? {}).flatMap((mediaType) => {
      const kind = toBodyKind(mediaType)

      return kind === undefined ? [] : [{ mediaType, kind }]
    })
    this.sent = this.mediaTypes.find(({ kind }) => kind === 'json') ?? this.mediaTypes.at(0)
    this.raw = this.sent?.kind === 'raw' ? undefined : this.mediaTypes.find(({ kind }) => kind === 'raw')
    this.supported = this.requestBody === undefined || this.sent !== undefined
  }
}

/**
 * The body that the SDK sends for an operation. A body can have several
 * media types, and the SDK sends the first JSON type, else the first type it
 * can encode. When the body has a raw type as well, a caller can give bytes
 * in place of the value, and the SDK sends them as the raw type. A caller
 * that wants any other type replaces `body` in the request it gets, with one
 * of the base file's body functions.
 */
export class OperationBody {
  /** The media type the SDK sends. `undefined` when the operation has no body. */
  media: BodyMedia | undefined
  /**
   * The raw media type that the SDK sends bytes as, when `media` is not raw
   * and the body has one. `undefined` otherwise.
   */
  raw: BodyMedia | undefined
  required: boolean
  /**
   * The schema of `media`. `undefined` only when the operation has no body.
   * An `application/octet-stream` body is bytes, whatever the document says.
   * Where the document gives no schema, a text body is bytes, a JSON body is
   * any value, and a form is an object of any values.
   */
  schema: OasSchema | OasRef<'schema'> | undefined
  /** What a caller gives as the body: what `schema` says, or that or bytes when the body has a `raw` type. */
  accepted: OasSchema | OasRef<'schema'> | undefined

  constructor({ operation }: OperationBodyArgs) {
    const { requestBody, sent, raw } = new BodyMediaTypes({ operation })
    const bytes = new OasString({ ...OasString.filler, format: Maybe.fromUndefined('binary') })
    const given = sent === undefined ? undefined : requestBody?.toSchema(sent.mediaType)

    this.media = sent
    this.raw = raw
    this.required = requestBody?.required === true
    this.schema = match(sent)
      .with(undefined, () => undefined)
      .with(
        { kind: 'raw', mediaType: P.when((type) => type.toLowerCase() === 'application/octet-stream') },
        () => bytes,
      )
      .with({ kind: 'raw' }, () => given ?? bytes)
      .with({ kind: 'json' }, () => given ?? new OasUnknown(OasUnknown.filler))
      .otherwise(() => given ?? new OasObject({ ...OasObject.filler, additionalProperties: true }))
    this.accepted = this.schema === undefined || raw === undefined
      ? this.schema
      : new OasUnion({ ...OasUnion.filler, members: [this.schema, bytes] })
  }
}
