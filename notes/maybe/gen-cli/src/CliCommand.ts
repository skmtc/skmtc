import { List, type Maybe, type OasOperationProjectionConstructorArgs } from '@skmtc/core'
import { List as TsList } from '@skmtc/lang-typescript'
import { CliAction, CliCheckSchemas } from './CliAction.ts'
import type { CliArgument } from './CliArgument.ts'
import { CliBodyInput } from './CliBodyInput.ts'
import { CliBuiltInOptions } from './CliBuiltInOptions.ts'
import { CliDescription, CliExitOverride, CliNewCommand, CliSummary } from './CliCalls.ts'
import { addChild } from './CliChildRef.ts'
import { CliHelpText } from './CliHelpText.ts'
import type { CliNegation, CliOption } from './CliOption.ts'
import { CliOutputKind } from './CliOutputKind.ts'
import { CliRequestBody } from './CliRequestBody.ts'
import { CliRequestData } from './CliRequestData.ts'
import { CliSlot } from './CliSlot.ts'
import { CommandAbout } from './CommandAbout.ts'
import { CommandInputs } from './CommandInputs.ts'
import { CommandPath } from './CommandPath.ts'
import { CliCommandBase } from './base.ts'
import type { CommandOptions, EnrichmentSchema } from './enrichments.ts'
import { ProgramSettings } from './ProgramSettings.ts'

/**
 * One operation as one commander `Command`, in its own file: one chain of
 * calls, one per line, ending in the action that sends the request.
 */
export class CliCommand extends CliCommandBase {
  newCommand: CliNewCommand
  summary: CliSummary
  description: CliDescription
  exitOverride: CliExitOverride
  positionals: TsList<CliArgument[], '\n  ', 'none'>
  /** The options of the parameters and body fields: each option, then its `--no-<name>` when it has one (spec R11). */
  fieldOptions: List<CliOption | CliNegation>
  body: CliBodyInput
  builtIns: CliBuiltInOptions
  help: CliHelpText
  action: CliAction

  constructor(
    { context, operation, settings, options }: OasOperationProjectionConstructorArgs<EnrichmentSchema, CommandOptions>,
  ) {
    super({ context, operation, settings, options })

    const commandPath = new CommandPath({ operation, enrichments: settings.enrichments, alias: options?.alias })
    const commandSettings = commandPath.settings
    const program = new ProgramSettings({ context })
    const destinationPath = settings.exportPath

    // First: a name clash fails before this command registers anything.
    const slot = new CliSlot({ context, parentPath: commandPath.parent, cliName: commandPath.name.kebab })

    // The document's extension values are external data: a value of the
    // wrong type was left out, and is a warning on this command, not an
    // error that would stop generation.
    commandSettings.problems.forEach((problem) => context.logger.warn(problem))

    const about = new CommandAbout({ operation, availability: commandSettings.availability })
    const command = commandPath.fullName.map((name) => name.kebab).join(' ')
    const requestBody = new CliRequestBody({ operation, overrides: commandSettings.properties })
    const binaryOutput = new CliOutputKind({ operation }).binary
    // Spec R21: a sentence, even `''`, or the method DELETE. `undefined` when the command does not ask.
    const confirm = commandSettings.confirm ?? (operation.method === 'delete' ? '' : undefined)

    const inputs = new CommandInputs({
      context,
      operation,
      settings: commandSettings,
      program,
      requestBody,
      cliName: commandPath.name.kebab,
      binaryOutput,
      destinationPath,
    })

    const schemas = new CliCheckSchemas({
      context,
      destinationPath,
      operation,
      requestBody,
      identifier: settings.identifier.name,
    })

    const request = new CliRequestData({
      operation,
      command,
      inputs,
      requestBody,
      confirm,
      security: program.security,
      binaryOutput,
    })

    this.newCommand = new CliNewCommand({ context, cliName: commandPath.name.kebab })
    this.summary = new CliSummary({ context, text: about.summary })
    this.description = new CliDescription({ context, text: about.description })
    this.exitOverride = new CliExitOverride({ context, destinationPath })
    this.positionals = new TsList(inputs.positionals, { separator: '\n  ' })
    this.fieldOptions = new List<CliOption | CliNegation>(
      inputs.options.flatMap((option): Maybe<CliOption | CliNegation>[] => [option, option.negation]),
      '\n  ',
    )
    // Spec R16 and R20: the whole body, and its media type when there is a choice.
    this.body = new CliBodyInput({ context, destinationPath, requestBody, names: inputs.names })
    this.builtIns = new CliBuiltInOptions({
      context,
      destinationPath,
      command,
      method: operation.method,
      path: operation.path,
      inputs,
      confirm,
      availability: commandSettings.availability,
      binaryOutput,
      body: request.data.body,
    })
    this.help = new CliHelpText({
      context,
      operation,
      program,
      epilogue: commandSettings.epilogue,
      placeholders: inputs.placeholders,
      command,
    })
    this.action = new CliAction({ context, destinationPath, data: request.data, schemas })

    this.register({ imports: { commander: ['Command'] } })

    // Last: a command that fails above is never added to its group.
    addChild({
      context,
      slot,
      identifier: settings.identifier.name,
      exportPath: settings.exportPath,
      hidden: commandSettings.hidden,
      summary: about.listed,
    })
  }

  override toString(): string {
    return `${this.newCommand}
  ${this.summary}
  ${this.description}
  ${this.exitOverride}
  ${this.positionals}
  ${this.fieldOptions}
  ${this.body}
  ${this.builtIns}
  ${this.help}
  ${this.action}`
  }
}
