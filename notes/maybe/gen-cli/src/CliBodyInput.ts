import type { GenerateContextType } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { match } from 'ts-pattern'
import type { CliRequestBody } from './CliRequestBody.ts'
import type { OptionNames } from './OptionNames.ts'

/** As cf's "Raw JSON request body (bypasses individual flags)". */
const STRUCTURED_HELP =
  'The whole body as JSON: inline, @file, or - for stdin. The body options are left out when it is given.'

/** Arguments for the body snippets. */
type CliBodyArgs = {
  context: GenerateContextType
  requestBody: CliRequestBody
  /** The long name of each option field, after the clash rules (spec R15). */
  names: OptionNames
}

/** Arguments for {@link RawBodyHelp}. */
type RawBodyHelpArgs = {
  requestBody: CliRequestBody
  names: OptionNames
}

/**
 * The help of `--body` for a raw body: `The body: @file, or - for stdin.`
 * Spec R19a: with a part option, a raw body is one part of a multipart form,
 * and the help names the part options.
 */
class RawBodyHelp {
  text: string

  constructor({ requestBody, names }: RawBodyHelpArgs) {
    const { parts } = requestBody
    const partOptions = parts === undefined ? [] : requestBody.fields
      .filter((field) => field.wireName !== parts.payload)
      .map((field) => `--${names.byField.get(field) ?? field.name.kebab}`)

    this.text = partOptions.length === 0
      ? 'The body: @file, or - for stdin.'
      : `The body: @file, or - for stdin. With ${
        partOptions.join(' or ')
      }, it is the ${parts?.payload} part of a multipart form.`
  }
}

/** Arguments for {@link CliBodyOption}. */
type CliBodyOptionArgs = CliBodyArgs

/**
 * `.option('--body <value>', ...)`: the whole body (spec R16). The help tells
 * how to give it, then gives the document's description of the body. `''`
 * when the operation has no body that the CLI can build.
 */
export class CliBodyOption extends TsSnippet {
  /** `undefined` when the operation has no body that the CLI can build. */
  description: string | undefined

  constructor({ context, requestBody, names }: CliBodyOptionArgs) {
    super({ context })

    const input = match(requestBody.defaultMediaType?.kind)
      .returnType<string | undefined>()
      .with(undefined, () => undefined)
      .with('raw', () => new RawBodyHelp({ requestBody, names }).text)
      .otherwise(() => STRUCTURED_HELP)

    this.description = input === undefined
      ? undefined
      : [input, requestBody.description].filter((part) => part !== '').join(' ')
  }

  override toString(): string {
    return this.description === undefined ? '' : `.option('--body <value>', ${JSON.stringify(this.description)})`
  }
}

/** Arguments for {@link CliContentTypeOption}. */
type CliContentTypeOptionArgs = {
  context: GenerateContextType
  destinationPath: string
  requestBody: CliRequestBody
}

/**
 * `--content-type`, when the body has more than one media type (spec R20).
 * `''` when it has one or none.
 */
export class CliContentTypeOption extends TsSnippet {
  /** The media types the CLI can send, in declared order. Empty when there is no choice. */
  mediaTypes: string[]
  /** The one it sends when the option is not given. */
  defaultMediaType: string

  constructor({ context, destinationPath, requestBody }: CliContentTypeOptionArgs) {
    super({ context })

    this.mediaTypes = requestBody.mediaTypes.length < 2 ? [] : requestBody.mediaTypes.map(({ mediaType }) => mediaType)
    this.defaultMediaType = requestBody.defaultMediaType?.mediaType ?? ''

    // Its own import: a command with no field options registers no `Option` otherwise.
    if (this.mediaTypes.length > 0) {
      this.register({ imports: { commander: ['Option'] }, destinationPath })
    }
  }

  override toString(): string {
    return this.mediaTypes.length === 0
      ? ''
      : `.addOption(new Option('--content-type <value>', "The media type of the body.").choices(${
        JSON.stringify(this.mediaTypes)
      }).default(${JSON.stringify(this.defaultMediaType)}))`
  }
}

/** Arguments for {@link CliBodyInput}. */
type CliBodyInputArgs = CliBodyArgs & {
  /** The command file. */
  destinationPath: string
}

/**
 * How a command takes its whole body: `--body`, and `--content-type` when
 * there is a choice of media type (spec R16, R20).
 */
export class CliBodyInput extends TsSnippet {
  body: CliBodyOption
  contentType: CliContentTypeOption

  constructor({ context, destinationPath, requestBody, names }: CliBodyInputArgs) {
    super({ context })

    this.body = new CliBodyOption({ context, requestBody, names })
    this.contentType = new CliContentTypeOption({ context, destinationPath, requestBody })
  }

  override toString(): string {
    return `${this.body}
  ${this.contentType}`
  }
}
