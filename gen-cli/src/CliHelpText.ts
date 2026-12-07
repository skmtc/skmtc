import type { GenerateContextType, Maybe, OasOperation } from '@skmtc/core'
import { List, TsSnippet } from '@skmtc/lang-typescript'
import { CliHelpAfter } from './CliCalls.ts'
import { CliProse } from './CliProse.ts'
import type { ProgramSettings } from './ProgramSettings.ts'
import { ScopeHelp } from './ScopeHelp.ts'

/** Arguments for {@link CliHelpText}. */
type CliHelpTextArgs = {
  context: GenerateContextType
  operation: OasOperation
  program: ProgramSettings
  /** The `epilogue` setting, or `undefined` when there is none. */
  epilogue: string | undefined
  /** The names in the path template, in order. */
  placeholders: string[]
  /** The command path below the program: `databases tables list`. */
  command: string
}

/**
 * The text after a command's generated help. Spec R38: one
 * `.addHelpText('after', ...)` call for each line, so no text has a line break.
 */
export class CliHelpText extends TsSnippet {
  /** The `epilogue` setting. `nothing` when there is none. */
  epilogue: Maybe<CliHelpAfter>
  /** One line for each scope parameter of the path (spec R8a). */
  scopes: List<CliHelpAfter[], '\n  ', 'none'>
  /** `Runs: GET /accounts/{account_id}/d1/database`. */
  request: CliHelpAfter
  /** `To see the request, run: cf d1 list --schema`. */
  schemaHint: CliHelpAfter

  constructor({ context, operation, program, epilogue, placeholders, command }: CliHelpTextArgs) {
    super({ context })

    this.epilogue = CliHelpAfter.from({ context, text: new CliProse({ text: epilogue }).text })
    this.scopes = new List(
      program.scopesOf(placeholders).map(([, { scopes }]) =>
        new CliHelpAfter({
          context,
          text: new ScopeHelp({ scopes, contextParameters: program.contextParameters }).text,
        })
      ),
      { separator: '\n  ' },
    )
    this.request = new CliHelpAfter({ context, text: `Runs: ${operation.method.toUpperCase()} ${operation.path}` })
    this.schemaHint = new CliHelpAfter({ context, text: `To see the request, run: ${program.bin} ${command} --schema` })
  }

  override toString(): string {
    return `${this.epilogue}
  ${this.scopes}
  ${this.request}
  ${this.schemaHint}`
  }
}
