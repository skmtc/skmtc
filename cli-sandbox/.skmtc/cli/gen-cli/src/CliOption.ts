import { type GenerateContextType, List, Maybe, nothing } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import type { CliField } from './CliField.ts'
import { CliFlags } from './CliFlags.ts'
import { type CliValue, toCliValue } from './CliValue.ts'
import type { Scalar } from './enrichments.ts'

/** Arguments for {@link CliDefault}. */
type CliDefaultArgs = {
  context: GenerateContextType
  value: Scalar
}

/** `.default(...)`: a value the CLI sends when the option is not given (spec R12). */
class CliDefault extends TsSnippet {
  value: Scalar

  constructor({ context, value }: CliDefaultArgs) {
    super({ context })

    this.value = value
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

  override toString(): string {
    return `.conflicts(${JSON.stringify(this.attributes)})`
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
  context: GenerateContextType
  field: CliField
}

/**
 * `"The zone. (required in the body) (deprecated) (default: 5)"`: the help
 * text of one option, as a string literal. The description, then the notes
 * that apply.
 */
class CliOptionHelp extends TsSnippet {
  /** The description, then each note that applies, with a space between them. */
  text: List<string>

  constructor({ context, field }: CliOptionHelpArgs) {
    super({ context })

    // The schema default is not shown when the CLI sends a default of its own.
    const shownDefault = field.sentDefault === undefined ? field.shownDefault : nothing

    this.text = new List([
      field.description,
      field.location === 'body' && field.required ? '(required in the body)' : nothing,
      field.deprecated ? '(deprecated)' : nothing,
      shownDefault.map((value) => `(default: ${JSON.stringify(value)})`),
    ], ' ')
  }

  override toString(): string {
    return JSON.stringify(`${this.text}`)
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
  /** The option's help text, as a string literal. */
  help: CliOptionHelp
  /** How the option reads its value: its kind, and `.choices(...)` or `.argParser(...)` when it needs one. */
  value: CliValue
  /**
   * The value the CLI sends when the option is not given. An override of
   * `null` is no default, as cf reads it: none is sent, and help shows none.
   */
  defaultValue: Maybe<CliDefault>
  /** `nothing` when the option conflicts with none. */
  conflicts: Maybe<CliConflicts>
  /** `--no-<name>`: the command renders it as its own chain call after this one. */
  negation: CliNegation

  constructor({ context, field, cliName, destinationPath, conflicts }: CliOptionArgs) {
    super({ context })

    this.field = field
    this.cliName = cliName
    this.value = toCliValue({ context, destinationPath, field })
    this.flags = new CliFlags({ context, cliName, short: field.short, takesValue: this.value.takesValue })
    this.help = new CliOptionHelp({ context, field })
    this.defaultValue = Maybe.fromUndefined(field.sentDefault)
      .map((value) => (value === null ? nothing : new CliDefault({ context, value })))
    this.conflicts = conflicts.length === 0 ? nothing : new CliConflicts({ context, attributes: conflicts })
    this.negation = new CliNegation({ context, cliName, field, value: this.value })

    this.register({ imports: { commander: ['Option'] }, destinationPath })
  }

  override toString(): string {
    // `.makeOptionMandatory()`: commander requires the option. `.hideHelp()`:
    // the option works, but help does not list it.
    const mandatory = this.field.mandatory ? '.makeOptionMandatory()' : ''
    const hidden = this.field.hidden ? '.hideHelp()' : ''

    return `.addOption(new Option('${this.flags}', ${this.help})${this.value.call}${mandatory}${this.defaultValue}${hidden}${this.conflicts})`
  }
}
