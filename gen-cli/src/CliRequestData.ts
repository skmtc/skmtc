import type { GenerateContextType, OasOperation } from '@skmtc/core'
import { omitNothing } from './omitNothing.ts'
import type { CliOption } from './CliOption.ts'
import type { CliBodyMedia, CliRawParts, CliRequestBody } from './CliRequestBody.ts'
import { CliWords } from './CliWords.ts'
import { OpenApiDocument } from './OpenApiDocument.ts'
import type { CommandInputs } from './CommandInputs.ts'

/** One positional, as the run base file reads it. */
type PositionalShape = {
  wire: string
  cli: string
}

/** One option, as the run base file reads it. `attribute` is commander's name for the option's value. */
type OptionShape = {
  attribute: string
  wire: string
  /** Where a body option's value goes: `['location', 'lat']`. A parameter's is its name alone. */
  path: string[]
  cli: string
  /** A nested body option's group, for cf's message when one is missing (`CliField.group`). Left out when there is none. */
  group?: string
  /** Whether the API requires a body option's value (`CliField.required`), so a missing object can name it. Left out when it does not, and for a parameter. */
  required?: boolean
  /** How the CLI asks for a required body option that is missing, as cf does. Left out when cf would not ask. */
  prompt?: PromptShape
  /** A body positional's place among the command's positionals (spec R17d). Left out for an option. */
  positional?: number
  /**
   * For a body option of a union member, the wire names of the body options
   * that member requires as well (cf's `implies`, `CliField.implies`). Left
   * out when there are none.
   */
  implies?: string[]
}

/**
 * How cf asks for a required body option that is missing, in a terminal:
 * text, masked text for a sensitive one, or one of a list (cf's
 * `promptForRequiredField` and `promptForRequiredEnumField`). The question is
 * the option's description; empty when it has none.
 */
type PromptShape = {
  kind: 'text' | 'secret' | 'enum'
  question: string
  choices?: string[]
}

/** The prompt for a required body option of `kind`, or `undefined` when cf does not ask for one of that kind. */
const toPromptShape = ({ field, value }: CliOption): PromptShape | undefined => {
  if (field.location !== 'body' || !field.required) {
    return undefined
  }

  switch (value.kind) {
    case 'string':
      return { kind: field.sensitive ? 'secret' : 'text', question: field.description }
    case 'enum':
      return { kind: 'enum', question: field.description, choices: value.choices }
    default:
      return undefined
  }
}

/** One query parameter, in the order it is sent. */
type QueryShape = {
  name: string
  explode: boolean
}

/** The body of a request, as the body base file reads it. Mirrors `CliBody` there. */
type BodyShape = {
  /** In declared order. The first JSON type is the default, else the first. */
  mediaTypes: CliBodyMedia[]
  defaultMediaType: string
  required: boolean
  /** The field options (spec R17). */
  fields: OptionShape[]
  /** The field options whose value is a file path. */
  files: string[]
  /** The multipart form a raw body can also be sent as (spec R19a), or `null`. */
  parts: CliRawParts | null
}

/** The request one command sends. Mirrors `CliRequest` in the request base file. */
export type CliRequestShape = {
  command: string
  method: string
  path: string
  positionals: PositionalShape[]
  options: OptionShape[]
  query: QueryShape[]
  headers: string[]
  security: string[][]
  sensitive: string[]
  body: BodyShape | null
  /** The confirmation sentence (spec R21): `''` when the command asks with no sentence, `null` when it does not ask. */
  confirm: string | null
  /** Whether the command has `--text`: its output is binary (spec R33a). */
  text: boolean
}

/** Arguments for {@link CliRequestData}. */
type CliRequestDataArgs = {
  context: GenerateContextType
  operation: OasOperation
  /** The command path below the program: `d1 list`. */
  command: string
  inputs: CommandInputs
  requestBody: CliRequestBody
  /** The confirmation sentence, or `undefined` when the command does not ask. */
  confirm: string | undefined
  /** The `security` enrichment, which replaces the operation's and the document's when set. */
  security: string[][] | undefined
  /** Whether the success response is binary (spec R33a). */
  binaryOutput: boolean
}

/** Arguments for {@link CliOptionShape}. */
type CliOptionShapeArgs = {
  option: CliOption
  /** The wire names of the body options: an implied property with no option of its own, an object, is left out. */
  bodyWires: Set<string>
}

/** The option shape of one `CliOption`, with commander's attribute name for its value. */
class CliOptionShape {
  shape: OptionShape

  constructor({ option, bodyWires }: CliOptionShapeArgs) {
    const implies = option.field.implies.filter((wire) => bodyWires.has(wire))

    this.shape = {
      attribute: new CliWords({ text: option.cliName }).camel,
      wire: option.field.wireName,
      path: option.field.wirePath,
      cli: option.cliName,
      group: option.field.group,
      // Only a body option: a missing object names the options it requires.
      required: (option.field.location === 'body' && option.field.required) || undefined,
      prompt: toPromptShape(option),
      implies: implies.length > 0 ? implies : undefined,
    }
  }
}

/**
 * The request description the command's action passes to `run`, built from
 * the same `CliArgument` and `CliOption` producers that render the command.
 *
 * Security is the `security` enrichment, else the operation's, else the
 * document's (spec R28): each requirement is one alternative, a list of
 * scheme names sent together. An operation with `security: []` sends no
 * credentials, unless the enrichment replaces it.
 */
export class CliRequestData {
  data: CliRequestShape

  constructor(
    {
      context,
      operation,
      command,
      inputs,
      requestBody,
      confirm,
      security,
      binaryOutput,
    }: CliRequestDataArgs,
  ) {
    const requirements = omitNothing(operation.security) ?? new OpenApiDocument({ context }).value.security ?? []
    const { positionals, sent: fields } = inputs
    const options = inputs.options.filter(({ field }) => field.location !== 'body')
    const bodyOptions = inputs.options.filter(({ field }) => field.location === 'body')
    const bodyWires = new Set(bodyOptions.map(({ field }) => field.wireName))

    this.data = {
      command,
      method: operation.method.toUpperCase(),
      path: operation.path,
      // A body positional is not a parameter: its value goes in the body, at its place among the positionals.
      positionals: positionals
        .filter(({ field }) => field.location !== 'body')
        .map(({ field }) => ({ wire: field.wireName, cli: field.name.kebab })),
      options: options.map((option) => new CliOptionShape({ option, bodyWires }).shape),
      query: fields.filter((field) => field.location === 'query').map((field) => ({
        name: field.wireName,
        explode: field.explode,
      })),
      headers: fields.filter((field) => field.location === 'header').map((field) => field.wireName),
      security: security ?? requirements.map(({ requirement }) => Object.keys(requirement)),
      sensitive: [...fields, ...bodyOptions.map(({ field }) => field)]
        .filter((field) => field.sensitive)
        .map((field) => field.wireName),
      body: requestBody.defaultMediaType === undefined ? null : {
        mediaTypes: requestBody.mediaTypes,
        defaultMediaType: requestBody.defaultMediaType.mediaType,
        required: requestBody.required,
        fields: [
          ...bodyOptions.map((option) => new CliOptionShape({ option, bodyWires }).shape),
          ...positionals.flatMap(({ field }, index): OptionShape[] =>
            field.location === 'body'
              ? [{
                attribute: new CliWords({ text: field.name.kebab }).camel,
                wire: field.wireName,
                path: field.wirePath,
                cli: field.name.kebab,
                positional: index,
              }]
              : []
          ),
        ],
        files: bodyOptions.filter(({ value }) => value.kind === 'file').map(({ field }) => field.wireName),
        parts: requestBody.parts ?? null,
      },
      confirm: confirm ?? null,
      text: binaryOutput,
    }
  }
}
