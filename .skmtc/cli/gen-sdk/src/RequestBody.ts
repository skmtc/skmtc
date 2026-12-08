import { type GenerateContextType, Maybe, nothing } from '@skmtc/core'
import { toStringLiteral, TsSnippet } from '@skmtc/lang-typescript'
import { match } from 'ts-pattern'
import { ARGS, BODY_ARG, LIB_REQUEST } from './base.ts'
import type { BodyMedia } from './OperationBody.ts'

/** Arguments for {@link BodyEncoding}. */
type BodyEncodingArgs = {
  context: GenerateContextType
  destinationPath: string
  media: BodyMedia
}

/**
 * `jsonBody(args.body)`: the body, encoded by the base file's function for
 * its kind. The media type is written when that function does not know it:
 * for a raw body, and for a JSON body that is not `application/json`.
 */
class BodyEncoding extends TsSnippet {
  /** The base file's function for the body's kind. */
  encoder: 'jsonBody' | 'formBody' | 'multipartBody' | 'rawBody'
  /** The media type, when the function takes it. */
  mediaType: Maybe<string>

  constructor({ context, destinationPath, media }: BodyEncodingArgs) {
    super({ context })

    this.encoder = match(media.kind)
      .returnType<BodyEncoding['encoder']>()
      .with('json', () => 'jsonBody')
      .with('form', () => 'formBody')
      .with('multipart', () => 'multipartBody')
      .with('raw', () => 'rawBody')
      .exhaustive()
    this.mediaType = match(media)
      .returnType<Maybe<string>>()
      .with({ kind: 'json', mediaType: 'application/json' }, () => nothing)
      .with({ kind: 'json' }, { kind: 'raw' }, ({ mediaType }) => Maybe.fromUndefined(mediaType))
      .otherwise(() => nothing)

    this.register({ imports: { [LIB_REQUEST]: [this.encoder] }, destinationPath })
  }

  override toString(): string {
    return `${this.encoder}(${ARGS}.${BODY_ARG}${this.mediaType.map((type) => `, ${toStringLiteral(type)}`)})`
  }
}

/** Arguments for {@link RequestBody}. */
type RequestBodyArgs = BodyEncodingArgs & {
  /** The raw media type that bytes are sent as, when the body has one next to `media`. */
  raw: BodyMedia | undefined
}

/**
 * `body: jsonBody(args.body),`: the body of the request. When the body has a
 * raw media type as well, bytes are sent as that type:
 * `body: args.body instanceof Blob ? rawBody(args.body, 'text/javascript') : jsonBody(args.body),`.
 */
export class RequestBody extends TsSnippet {
  encoding: BodyEncoding
  /** `nothing` when the body has one way to be given. */
  raw: Maybe<BodyEncoding>

  constructor({ context, destinationPath, media, raw }: RequestBodyArgs) {
    super({ context })

    this.encoding = new BodyEncoding({ context, destinationPath, media })
    this.raw = raw === undefined
      ? nothing
      : Maybe.fromUndefined(new BodyEncoding({ context, destinationPath, media: raw }))
  }

  override toString(): string {
    return `body: ${this.raw.map((raw) => `${ARGS}.${BODY_ARG} instanceof Blob ? ${raw} : `)}${this.encoding},`
  }
}
