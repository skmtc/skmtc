import type { GenerateContextType } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import type { CliArgument } from './CliArgument.ts'
import type { CliLocation } from './CliField.ts'
import type { CliOption } from './CliOption.ts'
import type { CliValueKind } from './CliValue.ts'
import { LIB_SCHEMA } from './paths.ts'

/** One positional or option in the `--schema` output. */
type SchemaInput = {
  /** The name on the command line. */
  name: string
  in: CliLocation
  /** The name on the wire. */
  wire: string
  required: boolean
  kind: CliValueKind
}

/** The body in the `--schema` output. */
type SchemaBody = {
  mediaTypes: string[]
  required: boolean
}

/** The `--schema` output: the request a command sends (spec R39). */
type CommandSchema = {
  command: string
  method: string
  path: string
  positionals: SchemaInput[]
  options: SchemaInput[]
  body: SchemaBody | null
  confirm: string | null
  availability: string | null
}

/** The part of a request description's body that `--schema` prints. */
export type SchemaBodySource = {
  mediaTypes: { mediaType: string }[]
  required: boolean
}

/** `.option('--schema', ...)`. `CliSchemaHandler` prints. */
export class CliSchemaOption extends TsSnippet {
  override toString(): string {
    return `.option('--schema', 'Print the request this command sends, and exit.')`
  }
}

/** Arguments for {@link CliSchemaHandler}. */
type CliSchemaHandlerArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  /** The command path below the program: `databases tables list`. */
  command: string
  method: string
  path: string
  positionals: CliArgument[]
  options: CliOption[]
  /** The confirmation sentence, or `undefined` when the command does not ask. */
  confirm: string | undefined
  availability: string | undefined
  /** The body of the request description, or `null` when the operation has none. */
  body: SchemaBodySource | null
}

/**
 * `.on('option:schema', () => printSchema({...}))`. The listener runs while
 * commander reads the options, before it checks the positionals, so
 * `--schema` needs none (spec R39). Built from the same `CliArgument` and
 * `CliOption` producers that render the command, so the two cannot disagree.
 */
export class CliSchemaHandler extends TsSnippet {
  schema: CommandSchema

  constructor(
    { context, destinationPath, command, method, path, positionals, options, confirm, availability, body }:
      CliSchemaHandlerArgs,
  ) {
    super({ context })

    this.schema = {
      command,
      method: method.toUpperCase(),
      path,
      positionals: positionals.map(({ field, value }) => ({
        name: field.name.kebab,
        in: field.location,
        wire: field.wireName,
        required: field.required,
        kind: value.kind,
      })),
      options: options.map(({ field, value, cliName }) => ({
        name: cliName,
        in: field.location,
        wire: field.wireName,
        required: field.required,
        kind: value.kind,
      })),
      body: body === null ? null : {
        mediaTypes: body.mediaTypes.map(({ mediaType }) => mediaType),
        required: body.required,
      },
      confirm: confirm ?? null,
      availability: availability ?? null,
    }

    this.register({ imports: { [LIB_SCHEMA]: ['printSchema'] }, destinationPath })
  }

  override toString(): string {
    return `.on('option:schema', () => printSchema(${JSON.stringify(this.schema)}))`
  }
}
