import type { GenerateContextType } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { CliSchemaHandler, type SchemaBodySource } from './CliSchema.ts'
import type { CommandInputs } from './CommandInputs.ts'

/** Arguments for {@link CliBuiltInOptions}. */
type CliBuiltInOptionsArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  /** The command path below the program: `databases tables list`. */
  command: string
  method: string
  path: string
  inputs: CommandInputs
  /** The confirmation sentence, or `undefined` when the command does not ask. */
  confirm: string | undefined
  availability: string | undefined
  /** Whether the success response is binary (spec R33a). */
  binaryOutput: boolean
  /** The body of the request description, or `null` when the operation has none. */
  body: SchemaBodySource | null
}

/**
 * The options that the CLI adds to a command, not the API: `--dry-run`
 * (spec R23), `--text` (R33a), `--force` (R22) and `--schema` (R39). Their
 * names are in `BUILT_IN_OPTIONS`, so no field option takes one.
 */
export class CliBuiltInOptions extends TsSnippet {
  /** Whether the success response is binary: the command then has `--text`, as cf's. */
  binaryOutput: boolean
  /** Whether the command asks before it runs: it then has `--force`. */
  asks: boolean
  /** Prints the request when `--schema` is given. */
  schemaHandler: CliSchemaHandler

  constructor(
    { context, destinationPath, command, method, path, inputs, confirm, availability, binaryOutput, body }:
      CliBuiltInOptionsArgs,
  ) {
    super({ context })

    this.binaryOutput = binaryOutput
    this.asks = confirm !== undefined
    this.schemaHandler = new CliSchemaHandler({
      context,
      destinationPath,
      command,
      method,
      path,
      positionals: inputs.positionals,
      options: inputs.options,
      confirm,
      availability,
      body,
    })
  }

  override toString(): string {
    return `.option('--dry-run', 'Print the request and send nothing.')
  ${this.binaryOutput ? `.option('--text', 'Write the response as UTF-8 text, also to a terminal.')` : ''}
  ${this.asks ? `.option('-f, --force', 'Skip the confirmation question.')` : ''}
  .option('--schema', 'Print the request this command sends, and exit.')
  ${this.schemaHandler}`
  }
}
