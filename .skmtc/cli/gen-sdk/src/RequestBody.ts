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
}

/**
 * `body: jsonBody(args.body),`: the body, encoded by the base file's
 * function for its kind. The media type is written when that function does
 * not know it: for a raw body, and for a JSON body that is not
 * `application/json`.
 */
export class RequestBody extends TsSnippet {
  /** The base file's function for the body's kind. */
  encoder: 'jsonBody' | 'formBody' | 'multipartBody' | 'rawBody'
  /** The media type, when the function takes it. */
  mediaType: Maybe<string>

  constructor({ context, destinationPath, media }: RequestBodyArgs) {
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

    this.register({ imports: { [LIB_REQUEST]: [this.encoder] }, destinationPath })
  }

  override toString(): string {
    return `body: ${this.encoder}(${ARGS}.${BODY_ARG}${this.mediaType.map((type) => `, ${toStringLiteral(type)}`)}),`
  }
}
