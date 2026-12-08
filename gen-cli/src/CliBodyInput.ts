import { type GenerateContextType, List as Words, type Maybe, type Nothing, nothing } from '@skmtc/core'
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
type CliBodyOptionArgs = {
  context: GenerateContextType
  /** How to give the body. */
  input: string
  /** The document's description of the body. */
  about: Maybe<string>
}

/**
 * `.option('--body <value>', ...)`: the whole body (spec R16). The help tells
 * how to give it, then gives the document's description of the body.
 */
export class CliBodyOption extends TsSnippet {
  description: string

  constructor({ context, input, about }: CliBodyOptionArgs) {
    super({ context })

    this.description = `${new Words([input, about], ' ')}`
  }

  /** The option, or `nothing` when the operation has no body that the CLI can build. */
  static from({ context, requestBody, names }: CliBodyArgs): CliBodyOption | Nothing {
    const about = requestBody.description

    return match(requestBody.defaultMediaType?.kind)
      .returnType<CliBodyOption | Nothing>()
      .with(undefined, () => nothing)
      .with('raw', () => new CliBodyOption({ context, input: new RawBodyHelp({ requestBody, names }).text, about }))
      .otherwise(() => new CliBodyOption({ context, input: STRUCTURED_HELP, about }))
  }

  override toString(): string {
    return `.option('--body <value>', ${JSON.stringify(this.description)})`
  }
}

/** Arguments for {@link CliContentTypeOption}. */
type CliContentTypeOptionArgs = {
  context: GenerateContextType
  destinationPath: string
  /** The media types the CLI can send, in declared order. */
  mediaTypes: string[]
  /** The one it sends when the option is not given. */
  defaultMediaType: string
}

/** Arguments for {@link CliContentTypeOption.from}. */
type CliContentTypeChoiceArgs = {
  context: GenerateContextType
  destinationPath: string
  requestBody: CliRequestBody
}

/** `--content-type`: the media type of the body, where the body has more than one (spec R20). */
export class CliContentTypeOption extends TsSnippet {
  mediaTypes: string[]
  defaultMediaType: string

  constructor({ context, destinationPath, mediaTypes, defaultMediaType }: CliContentTypeOptionArgs) {
    super({ context })

    this.mediaTypes = mediaTypes
    this.defaultMediaType = defaultMediaType

    // Its own import: a command with no field options registers no `Option` otherwise.
    this.register({ imports: { commander: ['Option'] }, destinationPath })
  }

  /** The option, or `nothing` when the body has one media type or none. */
  static from({ context, destinationPath, requestBody }: CliContentTypeChoiceArgs): CliContentTypeOption | Nothing {
    const { mediaTypes, defaultMediaType } = requestBody

    return mediaTypes.length < 2 || defaultMediaType === undefined ? nothing : new CliContentTypeOption({
      context,
      destinationPath,
      mediaTypes: mediaTypes.map(({ mediaType }) => mediaType),
      defaultMediaType: defaultMediaType.mediaType,
    })
  }

  override toString(): string {
    return `.addOption(new Option('--content-type <value>', "The media type of the body.").choices(${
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
  body: CliBodyOption | Nothing
  contentType: CliContentTypeOption | Nothing

  constructor({ context, destinationPath, requestBody, names }: CliBodyInputArgs) {
    super({ context })

    this.body = CliBodyOption.from({ context, requestBody, names })
    this.contentType = CliContentTypeOption.from({ context, destinationPath, requestBody })
  }

  override toString(): string {
    return `${this.body}
  ${this.contentType}`
  }
}
