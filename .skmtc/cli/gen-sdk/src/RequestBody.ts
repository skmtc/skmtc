import { type GenerateContextType, Maybe, nothing } from '@skmtc/core'
import { toStringLiteral, TsSnippet } from '@skmtc/lang-typescript'
import { match } from 'ts-pattern'
import { ARGS, BODY_ARG, LIB_REQUEST } from './base.ts'
import type { BodyMedia } from './OperationBody.ts'

/** Arguments for {@link RequestBody}. */
type RequestBodyArgs = {
  context: GenerateContextType
  destinationPath: string
  media: BodyMedia
  /** The raw media type that bytes are sent as, when the body has one next to `media`. */
  raw: BodyMedia | undefined
}

/**
 * `body: jsonBody(args.body),`: the body, encoded by the base file's
 * function for its kind. The media type is written when that function does
 * not know it: for a raw body, and for a JSON body that is not
 * `application/json`. When the body has a raw media type as well, bytes are
 * sent as that type:
 * `body: args.body instanceof Blob ? rawBody(args.body, 'text/javascript') : jsonBody(args.body),`.
 */
export class RequestBody extends TsSnippet {
  /** The base file's function for the body's kind. */
  encoder: 'jsonBody' | 'formBody' | 'multipartBody' | 'rawBody'
  /** The media type, when the function takes it. */
  mediaType: Maybe<string>
  /** The raw media type that bytes are sent as. `nothing` when the body has one way to be given. */
  raw: Maybe<string>

  constructor({ context, destinationPath, media, raw }: RequestBodyArgs) {
    super({ context })

    this.encoder = match(media.kind)
      .returnType<RequestBody['encoder']>()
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
    this.raw = Maybe.fromUndefined(raw?.mediaType)

    this.register({
      imports: { [LIB_REQUEST]: raw === undefined ? [this.encoder] : [this.encoder, 'rawBody'] },
      destinationPath,
    })
  }

  override toString(): string {
    const value = `${ARGS}.${BODY_ARG}`
    const bytes = this.raw.map((type) => `${value} instanceof Blob ? rawBody(${value}, ${toStringLiteral(type)}) : `)

    return `body: ${bytes}${this.encoder}(${value}${this.mediaType.map((type) => `, ${toStringLiteral(type)}`)}),`
  }
}
