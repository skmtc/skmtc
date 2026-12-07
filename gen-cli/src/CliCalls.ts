import { type GenerateContextType, type Maybe, Nothing, nothing } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { CliFlags } from './CliFlags.ts'
import { LIB_EXIT } from './paths.ts'

/**
 * The commander calls a command chain is made of. Each one renders its own
 * call only. The owner puts them in order.
 *
 * A call that a command can be without has a static `from`, which gives the
 * call, or `nothing` when the command does not have it. `nothing` renders `''`.
 */

/** Arguments for the snippets that hold one name. */
type CliNameArgs = {
  context: GenerateContextType
  /** A name in kebab-case. */
  cliName: string
}

/** Arguments for the snippets that hold one text. */
type CliTextArgs = {
  context: GenerateContextType
  text: string
}

/** `new Command('databases')`: the head of every chain. */
export class CliNewCommand extends TsSnippet {
  cliName: string

  constructor({ context, cliName }: CliNameArgs) {
    super({ context })

    this.cliName = cliName
  }

  override toString(): string {
    return `new Command('${this.cliName}')`
  }
}

/** Arguments for {@link CliTextCall.from}. */
type CliMaybeTextArgs = {
  context: GenerateContextType
  /** The text, or `nothing` when there is none. */
  text: Maybe<string>
}

/** A call that takes one text. A command with no text for it does not have the call. */
abstract class CliTextCall extends TsSnippet {
  /** The text, with no whitespace around it. */
  text: string

  constructor({ context, text }: CliTextArgs) {
    super({ context })

    this.text = text.trim()
  }

  /** The call, or `nothing` when there is no text. */
  static from<Call extends CliTextCall>(
    this: new (args: CliTextArgs) => Call,
    { context, text }: CliMaybeTextArgs,
  ): Maybe<Call> {
    return Nothing.is(text) ? nothing : new this({ context, text })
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

/** `.version("...")`, on the program. */
export class CliVersion extends TsSnippet {
  text: string

  constructor({ context, text }: CliTextArgs) {
    super({ context })

    this.text = text
  }

  override toString(): string {
    return `.version(${JSON.stringify(this.text)})`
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

/** `.configureHelp({ sortSubcommands: true })`: help lists children by name (spec R37). */
export class CliSortHelp extends TsSnippet {
  override toString(): string {
    return '.configureHelp({ sortSubcommands: true })'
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

/** `.option('--dry-run', ...)` (spec R23). */
export class CliDryRunOption extends TsSnippet {
  override toString(): string {
    return `.option('--dry-run', 'Print the request and send nothing.')`
  }
}

/** Arguments for {@link CliTextOption}. */
type CliTextOptionArgs = {
  context: GenerateContextType
  /** Whether the success response is binary. */
  binaryOutput: boolean
}

/** `.option('--text', ...)` (spec R33a), as cf's on a command with binary output. */
export class CliTextOption extends TsSnippet {
  /** The option, or `nothing` when the output is not binary. */
  static from({ context, binaryOutput }: CliTextOptionArgs): Maybe<CliTextOption> {
    return binaryOutput ? new CliTextOption({ context }) : nothing
  }

  override toString(): string {
    return `.option('--text', 'Write the response as UTF-8 text, also to a terminal.')`
  }
}

/** Arguments for {@link CliForceOption}. */
type CliForceOptionArgs = {
  context: GenerateContextType
  /** The confirmation sentence, or `nothing` when the command does not ask. */
  confirm: Maybe<string>
}

/** `.option('-f, --force', ...)` (spec R22): skips the confirmation question. */
export class CliForceOption extends TsSnippet {
  /** The option, or `nothing` when the command does not ask. */
  static from({ context, confirm }: CliForceOptionArgs): Maybe<CliForceOption> {
    return Nothing.is(confirm) ? nothing : new CliForceOption({ context })
  }

  override toString(): string {
    return `.option('-f, --force', 'Skip the confirmation question.')`
  }
}
