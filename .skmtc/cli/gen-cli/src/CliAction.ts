import { type GenerateContextType, Maybe, nothing, type OasOperation } from '@skmtc/core'
import { API_FILE, LIB_REQUEST as SDK_REQUEST, OperationArgs } from '@skmtc/gen-sdk'
import { List, type ListLines, toStringLiteral, TsSnippet } from '@skmtc/lang-typescript'
import invariant from 'tiny-invariant'
import { match } from 'ts-pattern'
import { RawBodyRead, SchemaBodyRead } from './ActionBody.ts'
import { ContentTypeChoice, RawParts, type RequestExpression, SdkRequestCall, SecretValues } from './ActionRequest.ts'
import { ArgsCheck, CommandValues, type ScopeChoice } from './ActionValues.ts'
import { type CliRequestBody, isFileSchema } from './CliRequestBody.ts'
import type { CommandInputs } from './CommandInputs.ts'
import { LIB_OUTPUT, LIB_PROGRESS, LIB_PROMPT, LIB_RUN } from './paths.ts'
import type { ProgramSettings } from './ProgramSettings.ts'

/** Arguments for {@link CliAction}. */
type CliActionArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  operation: OasOperation
  /** The SDK's request function of the operation. */
  requestFunction: string
  inputs: CommandInputs
  program: ProgramSettings
  requestBody: CliRequestBody
  /** The command's identifier: an inline schema has a name made from it. */
  identifier: string
  /** The confirmation sentence, or `undefined` when the command does not ask. */
  confirm: string | undefined
  /** Whether the success response is binary, so the command has `--text` (spec R33a). */
  binaryOutput: boolean
}

/**
 * `.action(function () { return runAction(async () => { ... }) })`: what the
 * command does, as code. It reads the values and checks them (spec R36),
 * reads the body, gets the request from the SDK, then prints it with
 * secrets masked (`--dry-run`, R23, R24) or sends it and prints the response
 * (R31 to R35). Before it sends, it asks, where the command needs
 * confirmation (R21, R22).
 *
 * The flow follows the generated handlers of cloudflare/cf
 * (`packages/cli/src/commands/_generated/*`).
 */
export class CliAction extends TsSnippet {
  /** One for each scope parameter of the path (spec R8a). */
  scopes: ListLines<ScopeChoice>
  /** `nothing` when the operation has no parameters. */
  args: Maybe<ArgsCheck>
  /** `nothing` when the operation has no body. */
  body: Maybe<SchemaBodyRead | RawBodyRead>
  /**
   * How the body is read with the raw media type in `--content-type`: a file
   * that is sent as it is (spec R20). `nothing` when the body has no raw
   * type next to its default one.
   */
  rawBody: Maybe<RawBodyRead>
  /** The SDK's request, with what the command line changes in it. */
  request: RequestExpression
  /** The path in the body of each sensitive property that has an option: `[['token'], ['origin', 'key']]`. */
  sensitiveBodyPaths: string[][]
  /** The confirmation sentence: `''` when the command asks with none, `nothing` when it does not ask. */
  confirm: Maybe<string>
  /** `POST /accounts/{account_id}/d1/database`: what the progress line shows. */
  requestLine: string
  /** Whether the command has `--text`. */
  text: boolean

  constructor(
    {
      context,
      destinationPath,
      operation,
      requestFunction,
      inputs,
      program,
      requestBody,
      identifier,
      confirm,
      binaryOutput,
    }: CliActionArgs,
  ) {
    super({ context })

    const at = { context, destinationPath }
    const sdkArgs = new OperationArgs({ operation })
    const sdkBody = sdkArgs.body
    const values = new CommandValues({ ...at, inputs, program })
    const bodyOptions = inputs.options.filter(({ field }) => field.location === 'body')
    const sensitive = inputs.sent.filter((field) => field.sensitive).map((field) => field.wireName)
    // `--content-type` names one of these, or one that the SDK's request function sends itself.
    const sent = [sdkBody.media?.mediaType, sdkBody.raw?.mediaType]
    const others = requestBody.mediaTypes.filter(({ mediaType }) => !sent.includes(mediaType))

    this.scopes = List.toLines(values.scopes)
    this.args = operation.toParams(['path', 'query', 'header']).length === 0
      ? nothing
      : new ArgsCheck({ ...at, operation, identifier, given: values.given })
    this.body = match(sdkBody)
      .returnType<CliAction['body']>()
      .with({ media: undefined }, () => nothing)
      .with({ media: { kind: 'raw' } }, ({ media, required }) => new RawBodyRead({ ...at, ...media, required }))
      .otherwise(({ schema, required }) => {
        invariant(schema !== undefined, `no schema for the body of ${operation.method} ${operation.path}`)

        return new SchemaBodyRead({ ...at, inputs, schema, required, identifier })
      })
    this.rawBody = sdkBody.raw === undefined
      ? nothing
      : new RawBodyRead({ ...at, ...sdkBody.raw, required: sdkBody.required })

    const call = new SdkRequestCall({
      context,
      functionName: requestFunction,
      sdkArgs,
      body: sdkBody.media === undefined ? undefined : {
        context,
        // The SDK takes a raw body as bytes when its schema is a file, else as text.
        text: sdkBody.media.kind === 'raw' && !isFileSchema(sdkBody.schema),
        required: sdkBody.required,
      },
    })
    const form = requestBody.parts === undefined
      ? call
      : new RawParts({ ...at, request: call, payload: requestBody.parts.payload, options: bodyOptions })
    const encoded = others.length === 0 ? form : new ContentTypeChoice({ ...at, request: form, others })

    this.request = sensitive.length === 0 ? encoded : new SecretValues({ ...at, request: encoded, names: sensitive })
    this.sensitiveBodyPaths = bodyOptions.filter(({ field }) => field.sensitive).map(({ field }) => field.wirePath)
    this.confirm = Maybe.fromUndefined(confirm)
    this.requestLine = `${operation.method.toUpperCase()} ${operation.path}`
    this.text = binaryOutput

    this.register({
      imports: {
        [LIB_OUTPUT]: ['printDryRun', 'printResponse'],
        // An empty list would write an import of nothing.
        ...(confirm === undefined ? {} : { [LIB_PROMPT]: ['confirmRequest'] }),
        'node:process': [{ default: 'process' }],
        [LIB_RUN]: ['runAction'],
        [LIB_PROGRESS]: ['withProgress'],
        [API_FILE]: ['api'],
        [SDK_REQUEST]: ['buildRequest', 'sendRequest'],
      },
      destinationPath,
    })
  }

  override toString(): string {
    const body = this.body.map((read) =>
      `const body = ${
        this.rawBody.map((raw) => `options.contentType === ${toStringLiteral(raw.mediaType)} ? ${raw} : `)
      }${read}`
    )
    const masked = this.sensitiveBodyPaths.length === 0
      ? ''
      : `, sensitiveBodyPaths: ${JSON.stringify(this.sensitiveBodyPaths)}`
    const confirmation = this.confirm.map((sentence) =>
      `await confirmRequest({sentence: ${
        toStringLiteral(sentence)
      }, requestLine: \`\${request.printable.method} \${request.printable.url}\`, force: options.force === true})`
    )

    return `.action(function () {
    return runAction(async () => {
      const options = this.opts()
      const globals = this.optsWithGlobals()
      const client = {api, baseUrl: globals.baseUrl}
      ${this.scopes}
      ${this.args}
      ${body}
      const request = buildRequest(client, ${this.request})

      if (options.dryRun === true) {
        printDryRun({request${masked}})
      }

      ${confirmation}
      const response = await withProgress(${toStringLiteral(this.requestLine)}, () => sendRequest(request))

      process.exitCode = await printResponse(response${this.text ? `, {text: options.text === true}` : ''})
    })
  })`
  }
}
