import type { GenerateContextType } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { CliFlags } from './CliFlags.ts'
import { LIB_EXIT } from './paths.ts'

/**
 * The commander calls a command chain is made of. Each one renders its own
 * call only. The owner puts them in order.
 *
 * A call that a command can be without holds the condition in its
 * constructor, and renders `''` when the command does not have it.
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

/** `.description("...")`: the command's full help text. `''` when there is no text. */
export class CliDescription extends TsSnippet {
  text: string

  constructor({ context, text }: CliTextArgs) {
    super({ context })

    this.text = text
  }

  override toString(): string {
    return this.text === '' ? '' : `.description(${JSON.stringify(this.text)})`
  }
}

/** `.summary("...")`: the one line that the parent's help lists. `''` when there is no text. */
export class CliSummary extends TsSnippet {
  text: string

  constructor({ context, text }: CliTextArgs) {
    super({ context })

    this.text = text
  }

  override toString(): string {
    return this.text === '' ? '' : `.summary(${JSON.stringify(this.text)})`
  }
}

/** `.addHelpText('after', "...")`: text after the generated help. `''` when there is no text. */
export class CliHelpAfter extends TsSnippet {
  text: string

  constructor({ context, text }: CliTextArgs) {
    super({ context })

    this.text = text
  }

  override toString(): string {
    return this.text === '' ? '' : `.addHelpText('after', ${JSON.stringify(this.text)})`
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

/**
 * `.option('--text', ...)` (spec R33a), as cf's on a command with binary
 * output. `''` when the output is not binary.
 */
export class CliTextOption extends TsSnippet {
  binaryOutput: boolean

  constructor({ context, binaryOutput }: CliTextOptionArgs) {
    super({ context })

    this.binaryOutput = binaryOutput
  }

  override toString(): string {
    return this.binaryOutput ? `.option('--text', 'Write the response as UTF-8 text, also to a terminal.')` : ''
  }
}

/** Arguments for {@link CliForceOption}. */
type CliForceOptionArgs = {
  context: GenerateContextType
  /** The confirmation sentence, or `undefined` when the command does not ask. */
  confirm: string | undefined
}

/**
 * `.option('-f, --force', ...)` (spec R22): skips the confirmation question.
 * `''` when the command does not ask.
 */
export class CliForceOption extends TsSnippet {
  asks: boolean

  constructor({ context, confirm }: CliForceOptionArgs) {
    super({ context })

    this.asks = confirm !== undefined
  }

  override toString(): string {
    return this.asks ? `.option('-f, --force', 'Skip the confirmation question.')` : ''
  }
}
