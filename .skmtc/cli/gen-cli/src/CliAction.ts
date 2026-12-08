import { type GenerateContextType, type Maybe, nothing, type OasOperation } from '@skmtc/core'
import { API_FILE, LIB_REQUEST as SDK_REQUEST, OperationArgs, OperationBody } from '@skmtc/gen-sdk'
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

/** Arguments for {@link DryRunPrint}. */
type DryRunPrintArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  /** The path in the body of each sensitive property that has an option: `[['token'], ['origin', 'key']]`. */
  sensitiveBodyPaths: string[][]
}

/**
 * `if (options.dryRun === true) { printDryRun({request, sensitiveBodyPaths: [['token']]}) }`:
 * `--dry-run` prints the request with secrets masked, and sends nothing
 * (spec R23, R24). As a generated command of cf, the command names the body
 * properties to mask.
 */
class DryRunPrint extends TsSnippet {
  sensitiveBodyPaths: string[][]

  constructor({ context, destinationPath, sensitiveBodyPaths }: DryRunPrintArgs) {
    super({ context })

    this.sensitiveBodyPaths = sensitiveBodyPaths

    this.register({ imports: { [LIB_OUTPUT]: ['printDryRun'] }, destinationPath })
  }

  override toString(): string {
    const paths = this.sensitiveBodyPaths.length === 0
      ? ''
      : `, sensitiveBodyPaths: ${JSON.stringify(this.sensitiveBodyPaths)}`

    return `if (options.dryRun === true) {
        printDryRun({request${paths}})
      }`
  }
}

/** Arguments for {@link Confirmation}. */
type ConfirmationArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  /** The confirmation sentence. `''` when the command asks with none. */
  sentence: string
}

/** `await confirmRequest({...})`: the command asks before it sends, unless `--force` is given (spec R21, R22). */
class Confirmation extends TsSnippet {
  sentence: string

  constructor({ context, destinationPath, sentence }: ConfirmationArgs) {
    super({ context })

    this.sentence = sentence

    this.register({ imports: { [LIB_PROMPT]: ['confirmRequest'] }, destinationPath })
  }

  override toString(): string {
    return `await confirmRequest({sentence: ${
      toStringLiteral(this.sentence)
    }, requestLine: \`\${request.printable.method} \${request.printable.url}\`, force: options.force === true})`
  }
}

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
 * reads the body, gets the request from the SDK, then prints it
 * (`--dry-run`, R23) or sends it and prints the response (R31 to R35).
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
  /** The SDK's request, with what the command line changes in it. */
  request: RequestExpression
  dryRun: DryRunPrint
  /** `nothing` when the command does not ask. */
  confirmation: Maybe<Confirmation>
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
    const sdkBody = new OperationBody({ operation })
    const values = new CommandValues({ ...at, inputs, program })
    const bodyOptions = inputs.options.filter(({ field }) => field.location === 'body')
    const sensitive = inputs.sent.filter((field) => field.sensitive).map((field) => field.wireName)
    // `--content-type` names one of these, or the one that the SDK's request function sends.
    const others = requestBody.mediaTypes.filter(({ mediaType }) => mediaType !== sdkArgs.body?.mediaType)

    this.scopes = List.toLines(values.scopes)
    this.args = operation.toParams(['path', 'query', 'header']).length === 0
      ? nothing
      : new ArgsCheck({ ...at, operation, identifier, given: values.given })
    this.body = match(sdkArgs.body)
      .returnType<CliAction['body']>()
      .with(undefined, () => nothing)
      .with({ kind: 'raw' }, ({ mediaType }) => new RawBodyRead({ ...at, mediaType, required: sdkBody.required }))
      .otherwise(() => {
        invariant(sdkBody.schema !== undefined, `no schema for the body of ${operation.method} ${operation.path}`)

        return new SchemaBodyRead({ ...at, inputs, schema: sdkBody.schema, required: sdkBody.required, identifier })
      })

    const call = new SdkRequestCall({
      context,
      functionName: requestFunction,
      sdkArgs,
      body: sdkArgs.body === undefined ? undefined : {
        context,
        // The SDK takes a raw body as bytes when its schema is a file, else as text.
        text: sdkArgs.body.kind === 'raw' && !isFileSchema(sdkBody.schema),
        required: sdkBody.required,
      },
    })
    const form = requestBody.parts === undefined
      ? call
      : new RawParts({ ...at, request: call, payload: requestBody.parts.payload, options: bodyOptions })
    const encoded = others.length === 0 ? form : new ContentTypeChoice({ ...at, request: form, others })

    this.request = sensitive.length === 0 ? encoded : new SecretValues({ ...at, request: encoded, names: sensitive })
    this.dryRun = new DryRunPrint({
      ...at,
      sensitiveBodyPaths: bodyOptions.filter(({ field }) => field.sensitive).map(({ field }) => field.wirePath),
    })
    this.confirmation = confirm === undefined ? nothing : new Confirmation({ ...at, sentence: confirm })
    this.requestLine = `${operation.method.toUpperCase()} ${operation.path}`
    this.text = binaryOutput

    this.register({
      imports: {
        'node:process': [{ default: 'process' }],
        [LIB_RUN]: ['runAction'],
        [LIB_PROGRESS]: ['withProgress'],
        [LIB_OUTPUT]: ['printResponse'],
        [API_FILE]: ['api'],
        [SDK_REQUEST]: ['buildRequest', 'sendRequest'],
      },
      destinationPath,
    })
  }

  override toString(): string {
    return `.action(function () {
    return runAction(async () => {
      const options = this.opts()
      const globals = this.optsWithGlobals()
      const client = {api, baseUrl: globals.baseUrl}
      ${this.scopes}
      ${this.args}
      ${this.body}
      const request = buildRequest(client, ${this.request})

      ${this.dryRun}

      ${this.confirmation}
      const response = await withProgress(${toStringLiteral(this.requestLine)}, () => sendRequest(request))

      process.exitCode = await printResponse(response${this.text ? `, {text: options.text === true}` : ''})
    })
  })`
  }
}
