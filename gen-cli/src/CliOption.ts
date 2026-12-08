import { type GenerateContextType, List as Words, nothing } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import type { CliField } from './CliField.ts'
import { CliFlags } from './CliFlags.ts'
import { type CliValue, CliValueChoice } from './CliValue.ts'
import type { Scalar } from './enrichments.ts'

/**
 * The calls on one `new Option(...)`. Each one holds its condition in its
 * constructor, and renders `''` when the option does not need it.
 */

/** Arguments for {@link CliMandatory}. */
type CliMandatoryArgs = {
  context: GenerateContextType
  field: CliField
}

/** `.makeOptionMandatory()`. `''` when commander does not require the option. */
class CliMandatory extends TsSnippet {
  mandatory: boolean

  constructor({ context, field }: CliMandatoryArgs) {
    super({ context })

    this.mandatory = field.mandatory
  }

  override toString(): string {
    return this.mandatory ? '.makeOptionMandatory()' : ''
  }
}

/** Arguments for {@link CliHideHelp}. */
type CliHideHelpArgs = {
  context: GenerateContextType
  field: CliField
}

/** `.hideHelp()`: the option works, but help does not list it. `''` when help lists it. */
class CliHideHelp extends TsSnippet {
  hidden: boolean

  constructor({ context, field }: CliHideHelpArgs) {
    super({ context })

    this.hidden = field.hidden
  }

  override toString(): string {
    return this.hidden ? '.hideHelp()' : ''
  }
}

/** Arguments for {@link CliDefault}. */
type CliDefaultArgs = {
  context: GenerateContextType
  field: CliField
}

/**
 * `.default(...)`: a value the CLI sends when the option is not given (spec
 * R12). `''` when it sends none. `null` is a value it can send.
 */
class CliDefault extends TsSnippet {
  value: Scalar | null | undefined

  constructor({ context, field }: CliDefaultArgs) {
    super({ context })

    this.value = field.sentDefault
  }

  override toString(): string {
    return this.value === undefined ? '' : `.default(${JSON.stringify(this.value)})`
  }
}

/** Arguments for {@link CliConflicts}. */
type CliConflictsArgs = {
  context: GenerateContextType
  /** Commander's attribute names of the options this one cannot be given with. */
  attributes: string[]
}

/**
 * `.conflicts([...])`: two body options from different members of a union
 * (spec R17). `''` when the option conflicts with none.
 */
class CliConflicts extends TsSnippet {
  attributes: string[]

  constructor({ context, attributes }: CliConflictsArgs) {
    super({ context })

    this.attributes = attributes
  }

  override toString(): string {
    return this.attributes.length === 0 ? '' : `.conflicts(${JSON.stringify(this.attributes)})`
  }
}

/** Arguments for {@link CliNegation}. */
type CliNegationArgs = {
  context: GenerateContextType
  /** The flag's long name. */
  cliName: string
  field: CliField
  value: CliValue
}

/**
 * `.addOption(new Option('--no-<name>', ...))`, its own chain call after the
 * option (spec R11). `''` unless the option is a boolean whose default is `true`.
 */
export class CliNegation extends TsSnippet {
  cliName: string
  /** Whether the flag can be turned off: a boolean whose default is `true`. */
  negatable: boolean

  constructor({ context, cliName, field, value }: CliNegationArgs) {
    super({ context })

    this.cliName = cliName
    this.negatable = value.kind === 'boolean' && field.shownDefault.valueOr(false) === true
  }

  override toString(): string {
    return this.negatable
      ? `.addOption(new Option('--no-${this.cliName}', ${JSON.stringify(`Turn off --${this.cliName}.`)}))`
      : ''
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
  text: string

  constructor({ field }: CliOptionHelpArgs) {
    const shownDefault = field.shownDefault.map((value) =>
      field.sentDefault === undefined ? `(default: ${JSON.stringify(value)})` : nothing
    )

    // The parts that apply, with a space between them.
    this.text = `${new Words([
      field.description,
      field.location === 'body' && field.required ? '(required in the body)' : nothing,
      field.deprecated ? '(deprecated)' : nothing,
      shownDefault,
    ], ' ')}`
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
  help: string
  /** How the option reads its value: its kind, and `.choices(...)` or `.argParser(...)` when it needs one. */
  value: CliValue
  mandatory: CliMandatory
  defaultValue: CliDefault
  hidden: CliHideHelp
  conflicts: CliConflicts
  /** `--no-<name>`: the command renders it as its own chain call after this one. */
  negation: CliNegation

  constructor({ context, field, cliName, destinationPath, conflicts }: CliOptionArgs) {
    super({ context })

    this.field = field
    this.cliName = cliName
    this.value = new CliValueChoice({ context, destinationPath, field }).value
    this.flags = new CliFlags({ context, cliName, short: field.short, takesValue: this.value.takesValue })
    this.help = new CliOptionHelp({ field }).text
    this.mandatory = new CliMandatory({ context, field })
    this.defaultValue = new CliDefault({ context, field })
    this.hidden = new CliHideHelp({ context, field })
    this.conflicts = new CliConflicts({ context, attributes: conflicts })
    this.negation = new CliNegation({ context, cliName, field, value: this.value })

    this.register({ imports: { commander: ['Option'] }, destinationPath })
  }

  override toString(): string {
    return `.addOption(new Option('${this.flags}', ${
      JSON.stringify(this.help)
    })${this.value.call}${this.mandatory}${this.defaultValue}${this.hidden}${this.conflicts})`
  }
}
