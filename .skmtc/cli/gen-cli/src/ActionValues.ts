import { capitalize, type GenerateContextType, type OasOperation } from '@skmtc/core'
import { ZodProjection } from '@skmtc/gen-zod'
import {
  handleKey,
  handlePropertyName,
  List,
  type ListArray,
  type ListObject,
  toStringLiteral,
  TsSnippet,
} from '@skmtc/lang-typescript'
import { CliWords } from './CliWords.ts'
import type { CommandInputs } from './CommandInputs.ts'
import type { ContextParameter, Scope } from './enrichments.ts'
import { LIB_VALUES } from './paths.ts'
import type { ProgramSettings } from './ProgramSettings.ts'

/** Arguments for {@link PositionalValue}. */
type PositionalValueArgs = {
  context: GenerateContextType
  /** The positional's place among the command's positionals. */
  index: number
}

/** `this.processedArgs[0]`: what one positional was given, as commander parsed it. */
export class PositionalValue extends TsSnippet {
  index: number

  constructor({ context, index }: PositionalValueArgs) {
    super({ context })

    this.index = index
  }

  override toString(): string {
    return `this.processedArgs[${this.index}]`
  }
}

/** Arguments for {@link OptionValue}. */
type OptionValueArgs = {
  context: GenerateContextType
  /** The option's long name: `force-query`. */
  cliName: string
}

/** `options.forceQuery`: what one option was given, under commander's name for it. */
export class OptionValue extends TsSnippet {
  /** Commander's attribute name of the option: `forceQuery` for `--force-query`. */
  attribute: string

  constructor({ context, cliName }: OptionValueArgs) {
    super({ context })

    this.attribute = new CliWords({ text: cliName }).camel
  }

  override toString(): string {
    return handlePropertyName(this.attribute, 'options')
  }
}

/** Arguments for {@link ContextValue}. */
type ContextValueArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  parameter: ContextParameter
}

/**
 * `contextValue({given: globals.account, env: 'CF_ACCOUNT_ID', option: 'account'})`:
 * a context parameter (spec R8), from its global option, then its
 * environment variable.
 */
export class ContextValue extends TsSnippet {
  /** Commander's attribute name of the global option. */
  attribute: string
  env: string
  option: string

  constructor({ context, destinationPath, parameter }: ContextValueArgs) {
    super({ context })

    this.attribute = new CliWords({ text: parameter.option }).camel
    this.env = parameter.env
    this.option = parameter.option

    this.register({ imports: { [LIB_VALUES]: ['contextValue'] }, destinationPath })
  }

  override toString(): string {
    return `contextValue({given: ${handlePropertyName(this.attribute, 'globals')}, env: ${
      toStringLiteral(this.env)
    }, option: ${toStringLiteral(this.option)}})`
  }
}

/** Arguments for {@link ScopeOption}. */
type ScopeOptionArgs = {
  context: GenerateContextType
  scope: Scope
  /** The context parameter that gives the scope's id. */
  parameter: ContextParameter
}

/** `{value: 'accounts', given: globals.account, env: 'CF_ACCOUNT_ID', option: 'account'}`: one scope a command can use. */
class ScopeOption extends TsSnippet {
  value: string
  /** Commander's attribute name of the global option. */
  attribute: string
  env: string
  option: string

  constructor({ context, scope, parameter }: ScopeOptionArgs) {
    super({ context })

    this.value = scope.value
    this.attribute = new CliWords({ text: parameter.option }).camel
    this.env = parameter.env
    this.option = parameter.option
  }

  override toString(): string {
    return `{value: ${toStringLiteral(this.value)}, given: ${handlePropertyName(this.attribute, 'globals')}, env: ${
      toStringLiteral(this.env)
    }, option: ${toStringLiteral(this.option)}}`
  }
}

/** Arguments for {@link ScopeChoice}. */
type ScopeChoiceArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  /** The name of the constant: `scope`. */
  name: string
  scopes: Scope[]
  contextParameters: Record<string, ContextParameter>
}

/**
 * `const scope = chooseScope([...])`: the scope a command uses, and its id
 * (spec R8a). The first scope is the default.
 */
export class ScopeChoice extends TsSnippet {
  name: string
  options: ListArray<ScopeOption>

  constructor({ context, destinationPath, name, scopes, contextParameters }: ScopeChoiceArgs) {
    super({ context })

    this.name = name
    // `ProgramSettings` checks that each scope names a context parameter.
    this.options = List.toArray(scopes.flatMap((scope) => {
      const parameter = contextParameters[scope.context]

      return parameter === undefined ? [] : [new ScopeOption({ context, scope, parameter })]
    }))

    this.register({ imports: { [LIB_VALUES]: ['chooseScope'] }, destinationPath })
  }

  override toString(): string {
    return `const ${this.name} = chooseScope(${this.options})`
  }
}

/** Arguments for {@link ScopeValue}. */
type ScopeValueArgs = {
  context: GenerateContextType
  /** The constant of the scope's {@link ScopeChoice}. */
  name: string
  /** The scope's own value (`accounts`), or the id that its context parameter gives. */
  part: 'value' | 'id'
}

/** `scope.value` or `scope.id`: one of the two path values that a scope fills. */
export class ScopeValue extends TsSnippet {
  name: string
  part: 'value' | 'id'

  constructor({ context, name, part }: ScopeValueArgs) {
    super({ context })

    this.name = name
    this.part = part
  }

  override toString(): string {
    return `${this.name}.${this.part}`
  }
}

/** Where a command gets one value from. */
export type ValueSource = PositionalValue | OptionValue | ContextValue | ScopeValue

/** Arguments for {@link GivenValue}. */
type GivenValueArgs = {
  context: GenerateContextType
  /** The parameter's name in the document. */
  wire: string
  source: ValueSource
}

/** `account_id: options.accountId`: one parameter with the value the command has for it. */
class GivenValue extends TsSnippet {
  wire: string
  source: ValueSource

  constructor({ context, wire, source }: GivenValueArgs) {
    super({ context })

    this.wire = wire
    this.source = source
  }

  override toString(): string {
    return `${handleKey(this.wire)}: ${this.source}`
  }
}

/** Arguments for {@link GivenName}. */
type GivenNameArgs = {
  context: GenerateContextType
  /** The parameter's name in the document. */
  wire: string
  /** The value's name on the command line: `<database-id>`, `--page` or `--account`. */
  name: string
}

/** `account_id: '--account-id'`: the name a problem with one parameter is reported by. */
class GivenName extends TsSnippet {
  wire: string
  name: string

  constructor({ context, wire, name }: GivenNameArgs) {
    super({ context })

    this.wire = wire
    this.name = name
  }

  override toString(): string {
    return `${handleKey(this.wire)}: ${toStringLiteral(this.name)}`
  }
}

/** One parameter of a command: its name in the document, where its value comes from, and its name on the command line. */
type Given = {
  wire: string
  source: ValueSource
  /** `undefined` for a scope's own value, which no option gives. */
  name: string | undefined
}

/** Arguments for {@link CommandValues}. */
type CommandValuesArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  inputs: CommandInputs
  program: ProgramSettings
}

/**
 * Where a command gets the value of each parameter it sends: a positional,
 * an option, a context parameter (spec R8) or a scope (R8a).
 */
export class CommandValues {
  /** One for each scope parameter of the path. */
  scopes: ScopeChoice[]
  given: Given[]

  constructor({ context, destinationPath, inputs, program }: CommandValuesArgs) {
    const { contextParameters } = program
    const scoped = program.scopesOf(inputs.placeholders).map(([wire, { id, scopes }], index) => ({
      wire,
      id,
      scopes,
      name: index === 0 ? 'scope' : `scope${index + 1}`,
    }))

    this.scopes = scoped.map(({ name, scopes }) =>
      new ScopeChoice({ context, destinationPath, name, scopes, contextParameters })
    )

    const fromScopes = scoped.flatMap(({ wire, id, scopes, name }): Given[] => {
      // A scope's id is named by the option of its default scope.
      const option = contextParameters[scopes[0].context]?.option

      return [
        { wire, source: new ScopeValue({ context, name, part: 'value' }), name: undefined },
        {
          wire: id,
          source: new ScopeValue({ context, name, part: 'id' }),
          name: option === undefined ? undefined : `--${option}`,
        },
      ]
    })
    const filled = new Set(fromScopes.map(({ wire }) => wire))

    // As cf, the program fills path parameters only: a query `zone_id` is the command's own `--zone-id`.
    const fromContext = inputs.sent.flatMap((field): Given[] => {
      const parameter = contextParameters[field.wireName]

      return field.location !== 'path' || filled.has(field.wireName) || parameter === undefined ? [] : [{
        wire: field.wireName,
        source: new ContextValue({ context, destinationPath, parameter }),
        name: `--${parameter.option}`,
      }]
    })
    const fromPositionals = inputs.positionals.flatMap(({ field }, index): Given[] =>
      field.location === 'body' ? [] : [{
        wire: field.wireName,
        source: new PositionalValue({ context, index }),
        name: `<${field.name.kebab}>`,
      }]
    )
    const fromOptions = inputs.options.flatMap(({ field, cliName }): Given[] =>
      field.location === 'body' ? [] : [{
        wire: field.wireName,
        source: new OptionValue({ context, cliName }),
        name: `--${cliName}`,
      }]
    )

    this.given = [...fromPositionals, ...fromOptions, ...fromContext, ...fromScopes]
  }
}

/** Arguments for {@link ArgsCheck}. */
type ArgsCheckArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  operation: OasOperation
  /** The command's identifier: the schema's name is made from it. */
  identifier: string
  given: Given[]
}

/**
 * `const args = checkArgs({schema: D1ListCommandParams, values: {...}, names: {...}})`:
 * every parameter the command has a value for, checked with the gen-zod
 * schema of the operation's parameters (spec R36). The schema is gen-zod's:
 * it renders beside the command, and only its name lands in this tree.
 */
export class ArgsCheck extends TsSnippet {
  /** The gen-zod schema of the operation's path, query and header parameters. */
  schemaName: string
  values: ListObject<GivenValue>
  /** The name of each value on the command line, for the message of a problem with it. */
  names: ListObject<GivenName>

  constructor({ context, destinationPath, operation, identifier, given }: ArgsCheckArgs) {
    super({ context })

    this.schemaName = context.insertNormalizedModel(ZodProjection, {
      schema: operation.toParametersObject(),
      fallbackName: `${capitalize(identifier)}Params`,
      destinationPath,
    }).identifier.name
    this.values = List.toObject(given.map(({ wire, source }) => new GivenValue({ context, wire, source })))
    this.names = List.toObject(
      given.flatMap(({ wire, name }) => name === undefined ? [] : [new GivenName({ context, wire, name })]),
    )

    this.register({ imports: { [LIB_VALUES]: ['checkArgs'] }, destinationPath })
  }

  override toString(): string {
    return `const args = checkArgs({schema: ${this.schemaName}, values: ${this.values}, names: ${this.names}})`
  }
}
