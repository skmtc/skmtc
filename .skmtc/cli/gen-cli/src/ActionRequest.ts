import type { GenerateContextType, OasParameter } from '@skmtc/core'
import { type BodyMedia, LIB_REQUEST as SDK_REQUEST, type OperationArgs } from '@skmtc/gen-sdk'
import {
  handleKey,
  handlePropertyName,
  List,
  type ListObject,
  toStringLiteral,
  TsSnippet,
} from '@skmtc/lang-typescript'
import { match } from 'ts-pattern'
import { OptionValue } from './ActionValues.ts'
import type { CliOption } from './CliOption.ts'
import { LIB_REQUEST } from './paths.ts'

/** Arguments for {@link CheckedValue}. */
type CheckedValueArgs = {
  context: GenerateContextType
  /** The parameter's name in the document. */
  name: string
}

/** `account_id: args.account_id`: one parameter of the SDK's request function, with its checked value. */
class CheckedValue extends TsSnippet {
  name: string

  constructor({ context, name }: CheckedValueArgs) {
    super({ context })

    this.name = name
  }

  override toString(): string {
    return `${handleKey(this.name)}: ${handlePropertyName(this.name, 'args')}`
  }
}

/** Arguments for {@link ValueGroup}. */
type ValueGroupArgs = {
  context: GenerateContextType
  /** The property of the SDK function's argument: `path`, `query` or `headers`. */
  name: string
  parameters: OasParameter[]
}

/** `path: {account_id: args.account_id}`: the parameters of one location, as the SDK's request function takes them. */
class ValueGroup extends TsSnippet {
  name: string
  values: ListObject<CheckedValue>

  constructor({ context, name, parameters }: ValueGroupArgs) {
    super({ context })

    this.name = name
    this.values = List.toObject(parameters.map((parameter) => new CheckedValue({ context, name: parameter.name })))
  }

  override toString(): string {
    return `${this.name}: ${this.values}`
  }
}

/** Arguments for {@link BodyValue}. */
type BodyValueArgs = {
  context: GenerateContextType
  /** Whether the SDK's request function takes the body as text. Else it takes what the command read. */
  text: boolean
  required: boolean
}

/**
 * `body`: the body the command read, as the SDK's request function
 * takes it. A raw body that the SDK takes as text is read as bytes, so it is
 * `body: await body.text()`.
 */
class BodyValue extends TsSnippet {
  text: boolean
  required: boolean

  constructor({ context, text, required }: BodyValueArgs) {
    super({ context })

    this.text = text
    this.required = required
  }

  override toString(): string {
    return this.text ? `body: await body${this.required ? '' : '?'}.text()` : 'body'
  }
}

/** Arguments for {@link SdkRequestCall}. */
type SdkRequestCallArgs = {
  context: GenerateContextType
  /** The SDK's request function of the operation. */
  functionName: string
  /** What the SDK's request function takes. */
  sdkArgs: OperationArgs
  /** How the body is given, or `undefined` when the command reads none. */
  body: BodyValueArgs | undefined
}

/**
 * `createApiAccountsAccountIdD1DatabaseRequest({path: {account_id: args.account_id}, body})`:
 * the operation's request, from the SDK. The command gives it the checked
 * parameters and the body. The SDK gives the method, the path, the query,
 * the headers and the security requirements.
 */
export class SdkRequestCall extends TsSnippet {
  functionName: string
  /** Whether the operation takes no parameter and no body: the function then takes no argument. */
  isEmpty: boolean
  values: ListObject<ValueGroup | BodyValue>

  constructor({ context, functionName, sdkArgs, body }: SdkRequestCallArgs) {
    super({ context })

    const groups = [
      { name: 'path', parameters: sdkArgs.path },
      { name: 'query', parameters: sdkArgs.query },
      { name: 'headers', parameters: sdkArgs.headers },
    ].filter(({ parameters }) => parameters.length > 0)

    this.functionName = functionName
    this.isEmpty = sdkArgs.isEmpty
    this.values = List.toObject([
      ...groups.map((group) => new ValueGroup({ context, ...group })),
      body === undefined ? undefined : new BodyValue(body),
    ])
  }

  override toString(): string {
    return `${this.functionName}(${this.isEmpty ? '' : this.values})`
  }
}

/** A request, as an expression: the SDK's, or the SDK's with what the command line changes in it. */
export type RequestExpression = SdkRequestCall | SecretValues | ContentTypeChoice | RawParts

/** Arguments for {@link SecretValues}. */
type SecretValuesArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  request: RequestExpression
  /** The names of the query and header parameters that are sensitive. */
  names: string[]
}

/** `withSecrets(<request>, ['cf-token'])`: the request, where the sensitive parameters print as `***` (spec R23). */
export class SecretValues extends TsSnippet {
  request: RequestExpression
  names: string[]

  constructor({ context, destinationPath, request, names }: SecretValuesArgs) {
    super({ context })

    this.request = request
    this.names = names

    this.register({ imports: { [LIB_REQUEST]: ['withSecrets'] }, destinationPath })
  }

  override toString(): string {
    return `withSecrets(${this.request}, ${JSON.stringify(this.names)})`
  }
}

/** Arguments for {@link Encoding}. */
type EncodingArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  media: BodyMedia
}

/** `'application/x-www-form-urlencoded': () => formBody(body)`: the body in one more media type, with the SDK's encoder. */
class Encoding extends TsSnippet {
  mediaType: string
  /** The SDK base-file function that encodes the body. */
  encoder: 'jsonBody' | 'formBody' | 'multipartBody' | 'rawBody'
  /** Whether the encoder takes the media type: more than one media type is JSON, and more than one is raw. */
  typed: boolean

  constructor({ context, destinationPath, media }: EncodingArgs) {
    super({ context })

    this.mediaType = media.mediaType
    this.encoder = match(media.kind)
      .returnType<Encoding['encoder']>()
      .with('json', () => 'jsonBody')
      .with('form', () => 'formBody')
      .with('multipart', () => 'multipartBody')
      .with('raw', () => 'rawBody')
      .exhaustive()
    this.typed = media.kind === 'json' || media.kind === 'raw'

    this.register({ imports: { [SDK_REQUEST]: [this.encoder] }, destinationPath })
  }

  override toString(): string {
    const type = this.typed ? `, ${toStringLiteral(this.mediaType)}` : ''

    return `${toStringLiteral(this.mediaType)}: () => ${this.encoder}(body${type})`
  }
}

/** Arguments for {@link ContentTypeChoice}. */
type ContentTypeChoiceArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  request: RequestExpression
  /** The media types that `--content-type` can name, without the one the SDK's request function sends. */
  others: BodyMedia[]
}

/**
 * `encodedAs(<request>, options.contentType, {...})`: the request, with its
 * body in the media type that `--content-type` names (spec R20).
 */
export class ContentTypeChoice extends TsSnippet {
  request: RequestExpression
  encodings: ListObject<Encoding>

  constructor({ context, destinationPath, request, others }: ContentTypeChoiceArgs) {
    super({ context })

    this.request = request
    this.encodings = List.toObject(others.map((media) => new Encoding({ context, destinationPath, media })))

    this.register({ imports: { [LIB_REQUEST]: ['encodedAs'] }, destinationPath })
  }

  override toString(): string {
    return `encodedAs(${this.request}, options.contentType, ${this.encodings})`
  }
}

/** Arguments for {@link PartValue}. */
type PartValueArgs = {
  context: GenerateContextType
  option: CliOption
}

/** `metadata: options.metadata`: one part of a form, with what its option gave. */
class PartValue extends TsSnippet {
  /** The part's name in the form. */
  name: string
  source: OptionValue

  constructor({ context, option }: PartValueArgs) {
    super({ context })

    this.name = option.field.wireName
    this.source = new OptionValue({ context, cliName: option.cliName })
  }

  override toString(): string {
    return `${handleKey(this.name)}: ${this.source}`
  }
}

/** Arguments for {@link RawParts}. */
type RawPartsArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  request: RequestExpression
  /** The part that `--body` is. */
  payload: string
  /** The options of the form's other parts. */
  options: CliOption[]
}

/**
 * `withParts(<request>, {payload: 'value', file: body, parts: {metadata: options.metadata}})`:
 * spec R19a, as cf's `kv keys put --metadata`. With a part option, the
 * request's body is a multipart form, and `--body` is its payload part.
 */
export class RawParts extends TsSnippet {
  request: RequestExpression
  payload: string
  parts: ListObject<PartValue>

  constructor({ context, destinationPath, request, payload, options }: RawPartsArgs) {
    super({ context })

    this.request = request
    this.payload = payload
    this.parts = List.toObject(options.map((option) => new PartValue({ context, option })))

    this.register({ imports: { [LIB_REQUEST]: ['withParts'] }, destinationPath })
  }

  override toString(): string {
    return `withParts(${this.request}, {payload: ${toStringLiteral(this.payload)}, file: body, parts: ${this.parts}})`
  }
}
