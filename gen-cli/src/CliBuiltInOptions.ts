import { fromUndefined, type GenerateContextType, type Maybe, type Nothing } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { CliDryRunOption, CliForceOption, CliTextOption } from './CliCalls.ts'
import { CliSchemaHandler, CliSchemaOption, type SchemaBodySource } from './CliSchema.ts'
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
  dryRun: CliDryRunOption
  text: CliTextOption | Nothing
  force: Maybe<CliForceOption>
  schema: CliSchemaOption
  /** Prints the request when `--schema` is given. */
  schemaHandler: CliSchemaHandler

  constructor(
    { context, destinationPath, command, method, path, inputs, confirm, availability, binaryOutput, body }:
      CliBuiltInOptionsArgs,
  ) {
    super({ context })

    this.dryRun = new CliDryRunOption({ context })
    this.text = CliTextOption.from({ context, binaryOutput })
    this.force = fromUndefined(confirm).map(() => new CliForceOption({ context }))
    this.schema = new CliSchemaOption({ context })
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
    return `${this.dryRun}
  ${this.text}
  ${this.force}
  ${this.schema}
  ${this.schemaHandler}`
  }
}
