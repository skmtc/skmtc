import { type GenerateContextType, List, type Maybe, type Nothing, nothing } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import type { CliField } from './CliField.ts'
import { CliFlags } from './CliFlags.ts'
import { type CliValue, CliValueChoice } from './CliValue.ts'
import type { Scalar } from './enrichments.ts'

/**
 * The calls on one `new Option(...)`. Each one is built with `from`, which
 * gives `nothing` when the option does not need the call. A call that exists
 * renders without a condition.
 */

/** Arguments for {@link CliMandatory}. */
type CliMandatoryArgs = {
  context: GenerateContextType
  field: CliField
}

/** `.makeOptionMandatory()`. */
class CliMandatory extends TsSnippet {
  /** `nothing` when commander does not require the option. */
  static from({ context, field }: CliMandatoryArgs): CliMandatory | Nothing {
    return field.mandatory ? new CliMandatory({ context }) : nothing
  }

  override toString(): string {
    return '.makeOptionMandatory()'
  }
}

/** Arguments for {@link CliHideHelp}. */
type CliHideHelpArgs = {
  context: GenerateContextType
  field: CliField
}

/** `.hideHelp()`: the option works, but help does not list it. */
class CliHideHelp extends TsSnippet {
  /** `nothing` when help lists the option. */
  static from({ context, field }: CliHideHelpArgs): CliHideHelp | Nothing {
    return field.hidden ? new CliHideHelp({ context }) : nothing
  }

  override toString(): string {
    return '.hideHelp()'
  }
}

/** Arguments for {@link CliDefault}. */
type CliDefaultArgs = {
  context: GenerateContextType
  /** The value to send. `null` is a value it can send. */
  value: Scalar | null
}

/** Arguments for {@link CliDefault.from}. */
type CliDefaultFromArgs = {
  context: GenerateContextType
  field: CliField
}

/** `.default(...)`: a value the CLI sends when the option is not given (spec R12). */
class CliDefault extends TsSnippet {
  value: Scalar | null

  constructor({ context, value }: CliDefaultArgs) {
    super({ context })

    this.value = value
  }

  /** `nothing` when the CLI sends no value. */
  static from({ context, field }: CliDefaultFromArgs): CliDefault | Nothing {
    const value = field.sentDefault

    return value === undefined ? nothing : new CliDefault({ context, value })
  }

  override toString(): string {
    return `.default(${JSON.stringify(this.value)})`
  }
}

/** Arguments for {@link CliConflicts}. */
type CliConflictsArgs = {
  context: GenerateContextType
  /** Commander's attribute names of the options this one cannot be given with. */
  attributes: string[]
}

/** `.conflicts([...])`: two body options from different members of a union (spec R17). */
class CliConflicts extends TsSnippet {
  attributes: string[]

  constructor({ context, attributes }: CliConflictsArgs) {
    super({ context })

    this.attributes = attributes
  }

  /** `nothing` when the option conflicts with none. */
  static from({ context, attributes }: CliConflictsArgs): CliConflicts | Nothing {
    return attributes.length === 0 ? nothing : new CliConflicts({ context, attributes })
  }

  override toString(): string {
    return `.conflicts(${JSON.stringify(this.attributes)})`
  }
}

/** Arguments for {@link CliNegation}. */
type CliNegationArgs = {
  context: GenerateContextType
  /** The flag's long name. */
  cliName: string
}

/** Arguments for {@link CliNegation.from}. */
type CliNegationFromArgs = CliNegationArgs & {
  field: CliField
  value: CliValue
}

/**
 * `.addOption(new Option('--no-<name>', ...))`, its own chain call after the
 * option (spec R11).
 */
export class CliNegation extends TsSnippet {
  cliName: string

  constructor({ context, cliName }: CliNegationArgs) {
    super({ context })

    this.cliName = cliName
  }

  /** `nothing` unless the option is a boolean whose default is `true`. */
  static from({ context, cliName, field, value }: CliNegationFromArgs): CliNegation | Nothing {
    return value.kind === 'boolean' && field.shownDefault === true ? new CliNegation({ context, cliName }) : nothing
  }

  override toString(): string {
    return `.addOption(new Option('--no-${this.cliName}', ${JSON.stringify(`Turn off --${this.cliName}.`)}))`
  }
}

/** Arguments for {@link CliOptionHelp}. */
type CliOptionHelpArgs = {
  field: CliField
}

/**
 * The help text of one option: the description, then "(required in the
 * body)", "(deprecated)" and the schema default, when they apply.
 */
class CliOptionHelp {
  parts: List<string>

  constructor({ field }: CliOptionHelpArgs) {
    const showsDefault = field.shownDefault !== undefined && field.sentDefault === undefined

    this.parts = new List([
      field.description === '' ? nothing : field.description,
      field.location === 'body' && field.required ? '(required in the body)' : nothing,
      field.deprecated ? '(deprecated)' : nothing,
      showsDefault ? `(default: ${JSON.stringify(field.shownDefault)})` : nothing,
    ], ' ')
  }

  toString(): string {
    return `${this.parts}`
  }
}

/** Arguments for {@link CliOption}. */
type CliOptionArgs = {
  context: GenerateContextType
  field: CliField
  /** The option's long name, after the clash rules (spec R15). */
  cliName: string
  /** The command file. */
  destinationPath: string
  /** Commander's attribute names of the options this one cannot be given with. */
  conflicts: string[]
}

/**
 * `.addOption(new Option('-z, --zone <value>', "..."))`: one option, for one
 * parameter or body field (spec R10). The constructor selects the value kind
 * once.
 */
export class CliOption extends TsSnippet {
  field: CliField
  cliName: string
  /** `-z, --zone <value>`: the short and long forms, then the placeholder. */
  flags: CliFlags
  help: CliOptionHelp
  /** How the option reads its value: `.choices(...)`, `.argParser(...)`, or `''`. */
  value: CliValue
  mandatory: Maybe<CliMandatory>
  defaultValue: Maybe<CliDefault>
  hidden: Maybe<CliHideHelp>
  conflicts: Maybe<CliConflicts>
  /** `--no-<name>`: the command renders it as its own chain call after this one. */
  negation: Maybe<CliNegation>

  constructor({ context, field, cliName, destinationPath, conflicts }: CliOptionArgs) {
    super({ context })

    this.field = field
    this.cliName = cliName
    this.value = new CliValueChoice({ context, destinationPath, field }).value
    this.flags = new CliFlags({ context, cliName, short: field.short, takesValue: this.value.takesValue })
    this.help = new CliOptionHelp({ field })
    this.mandatory = CliMandatory.from({ context, field })
    this.defaultValue = CliDefault.from({ context, field })
    this.hidden = CliHideHelp.from({ context, field })
    this.conflicts = CliConflicts.from({ context, attributes: conflicts })
    this.negation = CliNegation.from({ context, cliName, field, value: this.value })

    this.register({ imports: { commander: ['Option'] }, destinationPath })
  }

  override toString(): string {
    return `.addOption(new Option('${this.flags}', ${
      JSON.stringify(`${this.help}`)
    })${this.value}${this.mandatory}${this.defaultValue}${this.hidden}${this.conflicts})`
  }
}
