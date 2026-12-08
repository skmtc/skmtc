import type { GenerateContextType } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { CliFlags } from './CliFlags.ts'
import { LIB_EXIT } from './paths.ts'

/**
 * The commander calls of a chain that need a producer: a call that a command
 * can be without, a call that repeats, and the call that registers an import.
 * A call that is always there is a line in its owner's template.
 */

/** Arguments for the snippets that hold one text. */
type CliTextArgs = {
  context: GenerateContextType
  text: string
}

/** A call that takes one text. A command with no text for it does not have the call. */
abstract class CliTextCall extends TsSnippet {
  text: string

  constructor({ context, text }: CliTextArgs) {
    super({ context })

    this.text = text
  }
}

/** `.description("...")`: the command's full help text. */
export class CliDescription extends CliTextCall {
  override toString(): string {
    return `.description(${JSON.stringify(this.text)})`
  }
}

/** `.summary("...")`: the one line that the parent's help lists. */
export class CliSummary extends CliTextCall {
  override toString(): string {
    return `.summary(${JSON.stringify(this.text)})`
  }
}

/** `.addHelpText('after', "...")`: text after the generated help. */
export class CliHelpAfter extends CliTextCall {
  override toString(): string {
    return `.addHelpText('after', ${JSON.stringify(this.text)})`
  }
}

/** Arguments for {@link CliExitOverride}. */
type CliExitOverrideArgs = {
  context: GenerateContextType
  /** The file of the command, which imports the handler. */
  destinationPath: string
}

/**
 * `.exitOverride(exitOnCommanderError)`: a usage error exits 2, not
 * commander's 1 (spec R35). Commander does not pass this setting to a
 * command added with `addCommand`, so every command and group has its own.
 */
export class CliExitOverride extends TsSnippet {
  constructor({ context, destinationPath }: CliExitOverrideArgs) {
    super({ context })

    this.register({ imports: { [LIB_EXIT]: ['exitOnCommanderError'] }, destinationPath })
  }

  override toString(): string {
    return '.exitOverride(exitOnCommanderError)'
  }
}

/** Arguments for {@link CliGlobalOption}. */
type CliGlobalOptionArgs = {
  context: GenerateContextType
  /** The option's long name. */
  cliName: string
  /** One letter, or `undefined`. */
  short: string | undefined
  description: string
}

/**
 * `.option('-a, --account <value>', "...")` on the program: one context
 * parameter (spec R8). Its environment variable is the fallback, read in M2.
 */
export class CliGlobalOption extends TsSnippet {
  flags: CliFlags
  description: string

  constructor({ context, cliName, short, description }: CliGlobalOptionArgs) {
    super({ context })

    this.flags = new CliFlags({ context, cliName, short, takesValue: true })
    this.description = description
  }

  override toString(): string {
    return `.option('${this.flags}', ${JSON.stringify(this.description)})`
  }
}
