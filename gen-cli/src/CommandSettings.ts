import type { OasOperation } from '@skmtc/core'
import invariant from 'tiny-invariant'
import { match } from 'ts-pattern'
import { CommandAliases } from './CommandDefaults.ts'
import type {
  Availability,
  CommandAlias,
  CommandEnrichment,
  ParameterOverride,
  PropertyOverride,
} from './enrichments.ts'
import { ForgeExtensions, toForgePropertyOverrides } from './ForgeExtensions.ts'

/** Arguments for {@link MergedOverrides}. */
type MergedOverridesArgs<Override> = {
  lower: Record<string, Override>
  upper: Record<string, Override>
}

/** The overrides of two sources, by name, merged key by key: `upper` wins. */
class MergedOverrides<Override extends object> {
  byName: Record<string, Override>

  constructor({ lower, upper }: MergedOverridesArgs<Override>) {
    const names = new Set([...Object.keys(lower), ...Object.keys(upper)])

    this.byName = Object.fromEntries([...names].map((name) => [name, { ...lower[name], ...upper[name] }]))
  }
}

/** Arguments for {@link GroupNames}. */
type GroupNamesArgs = {
  /** A dotted group path: `d1.databases`. */
  text: string
}

/** Group names from a dotted string, top level first. Empty names are left out. */
class GroupNames {
  names: string[]

  constructor({ text }: GroupNamesArgs) {
    this.names = text.split('.').filter((name) => name !== '')
  }
}

/** Arguments for {@link CommandSettings}. */
type CommandSettingsArgs = {
  operation: OasOperation
  /** The command's subject enrichment from `skmtc.config.json`. */
  enrichment: CommandEnrichment
}

/**
 * One command's settings, from its two sources (spec R0): the enrichment in
 * `skmtc.config.json` wins over the `x-forge-*` extension, setting by setting.
 * Overrides merge key by key. An alias (spec R3a) has its own settings and
 * takes none of the operation's, except the body property overrides. Each
 * kind is a subclass: {@link OperationSettings}, {@link AliasSettings}.
 *
 * Pure, so the identity statics can build it before the command exists.
 */
export abstract class CommandSettings {
  /** Group names, top level first; `[]` for a root command; `undefined` to take them from the path. */
  abstract group: string[] | undefined
  /** The command name, or `undefined` to take it from the method. */
  abstract name: string | undefined
  abstract hidden: boolean
  abstract availability: Availability | undefined
  /** The confirmation sentence. `''` still needs confirmation (spec R21). */
  abstract confirm: string | undefined
  abstract epilogue: string | undefined
  /** By wire name. */
  abstract parameters: Record<string, ParameterOverride>
  /**
   * By property name, from the `properties` enrichment over `x-forge-params`
   * (spec R17d). The rest of the extension side, `x-forge-property-name` and
   * `x-forge-sensitive`, sits on each property's schema, where
   * `CliPropertyField` reads it.
   */
  properties: Record<string, PropertyOverride>
  /** The operation's `x-forge-*` extensions, checked. */
  forge: ForgeExtensions
  /** A sentence for each `x-forge-*` value of the operation left out: the command logs it as a warning. */
  problems: string[]

  constructor({ operation, enrichment }: CommandSettingsArgs) {
    this.forge = new ForgeExtensions({ extensionFields: operation.extensionFields })
    this.problems = this.forge.problems
    this.properties = new MergedOverrides({
      lower: toForgePropertyOverrides({
        parameters: this.forge.parameters,
        parameterNames: operation.toParams().map(({ name }) => name),
      }),
      upper: enrichment?.properties ?? {},
    }).byName
  }
}

/** The settings of the operation's own command: the enrichment over the `x-forge-*` extensions. */
export class OperationSettings extends CommandSettings {
  group: string[] | undefined
  name: string | undefined
  hidden: boolean
  availability: Availability | undefined
  confirm: string | undefined
  epilogue: string | undefined
  parameters: Record<string, ParameterOverride>

  constructor({ operation, enrichment = {} }: CommandSettingsArgs) {
    super({ operation, enrichment })

    // An empty group in the enrichment is not set: the extension's is used.
    const group = new GroupNames({ text: enrichment.group ?? '' }).names

    this.group = group.length > 0 ? group : this.forge.group
    this.name = enrichment.name ?? this.forge.name
    this.hidden = enrichment.hidden ?? this.forge.hidden ?? false
    this.availability = enrichment.availability ?? this.forge.availability
    this.confirm = enrichment.confirm ?? this.forge.confirm
    this.epilogue = enrichment.epilogue ?? this.forge.epilogue
    this.parameters = new MergedOverrides({ lower: this.forge.parameters, upper: enrichment.parameters ?? {} }).byName
  }
}

/** Arguments for {@link AliasSettings}. */
type AliasSettingsArgs = CommandSettingsArgs & {
  /** The alias this command is built for (spec R3a). */
  alias: CommandAlias
}

/**
 * The settings of an alias's command (spec R3a): the alias's own. Its group
 * is its own even when empty, which makes a root command.
 */
export class AliasSettings extends CommandSettings {
  group: string[] | undefined
  name: string | undefined
  hidden: boolean
  availability: Availability | undefined
  confirm: string | undefined
  epilogue: string | undefined
  parameters: Record<string, ParameterOverride>

  constructor({ operation, enrichment, alias }: AliasSettingsArgs) {
    super({ operation, enrichment })

    this.group = new GroupNames({ text: alias.group }).names
    this.name = alias.name
    this.hidden = alias.hidden ?? false
    this.availability = alias.availability
    this.confirm = alias.confirm
    this.epilogue = alias.epilogue
    this.parameters = alias.parameters ?? {}
  }
}

/** Arguments for {@link CommandSettingsChoice}. */
type CommandSettingsChoiceArgs = CommandSettingsArgs & {
  /** An index into the operation's aliases (spec R3a), or `undefined` for its own command. */
  alias: number | undefined
}

/** Selects the settings of one command, once: the operation's own, or one alias's (spec R3a). */
export class CommandSettingsChoice {
  settings: CommandSettings

  constructor({ operation, enrichment, alias }: CommandSettingsChoiceArgs) {
    this.settings = match(alias)
      .returnType<CommandSettings>()
      .with(undefined, () => new OperationSettings({ operation, enrichment }))
      .otherwise((index) => {
        const aliasSettings = new CommandAliases({ operation, enrichment }).aliases?.[index]

        invariant(aliasSettings !== undefined, `no alias ${index} of ${operation.method} ${operation.path}`)

        return new AliasSettings({ operation, enrichment, alias: aliasSettings })
      })
  }
}
