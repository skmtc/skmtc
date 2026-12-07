import type { OasOperation } from '@skmtc/core'
import invariant from 'tiny-invariant'
import { CliRequestBody } from './CliRequestBody.ts'
import type { CommandAlias, CommandEnrichment, ParameterOverride, PropertyOverride } from './enrichments.ts'
import {
  ForgeExtensions,
  ForgeParameterExtensions,
  ForgeSchemaExtensions,
  toForgePropertyOverrides,
} from './ForgeExtensions.ts'
import { OperationVendorExtensions, ParameterVendorExtensions, SchemaVendorExtensions } from './VendorExtensions.ts'

/** Arguments for {@link ParameterDefaults}. */
type ParameterDefaultsArgs = {
  operation: OasOperation
  /** `x-forge-params`, by parameter name. */
  overrides: Record<string, ParameterOverride>
}

/**
 * The parameter overrides the document gives, by wire name: `x-forge-params`,
 * then the name and `sensitive` from the native key, else the vendor key.
 */
class ParameterDefaults {
  overrides: Record<string, ParameterOverride>

  constructor({ operation, overrides }: ParameterDefaultsArgs) {
    this.overrides = Object.fromEntries(
      operation.toParams(['path', 'query', 'header']).flatMap((parameter) => {
        const { extensionFields } = parameter.toSchema().resolve()
        const forgeSchema = new ForgeSchemaExtensions({ extensionFields })
        const vendorSchema = new SchemaVendorExtensions({ extensionFields })
        const override: ParameterOverride = {
          ...overrides[parameter.name],
          name: new ForgeParameterExtensions({ extensionFields: parameter.extensionFields }).name ??
            new ParameterVendorExtensions({ extensionFields: parameter.extensionFields }).name,
          sensitive: forgeSchema.sensitive ?? vendorSchema.sensitive,
        }

        return Object.values(override).some((value) => value !== undefined) ? [[parameter.name, override]] : []
      }),
    )
  }
}

/** Arguments for {@link PropertyDefaults}. */
type PropertyDefaultsArgs = {
  operation: OasOperation
  /** `x-forge-params`, by name: an entry for a body property can make it a positional (spec R17d). */
  overrides: Record<string, ParameterOverride>
}

/**
 * The overrides the document gives each top-level body property that is a
 * field option (spec R17, R18): the name and `sensitive` from the native key
 * on the property's schema, else the vendor key, and `positional` from
 * `x-forge-params` (spec R17d).
 */
class PropertyDefaults {
  overrides: Record<string, PropertyOverride>

  constructor({ operation, overrides }: PropertyDefaultsArgs) {
    const forgeProperties = toForgePropertyOverrides({
      parameters: overrides,
      parameterNames: operation.toParams().map(({ name }) => name),
    })

    this.overrides = Object.fromEntries(
      new CliRequestBody({ operation, overrides: {} }).fields.flatMap(({ wireName, schema }) => {
        const forgeSchema = new ForgeSchemaExtensions({ extensionFields: schema.extensionFields })
        const vendorSchema = new SchemaVendorExtensions({ extensionFields: schema.extensionFields })
        const override: PropertyOverride = {
          name: forgeSchema.name ?? vendorSchema.name,
          sensitive: forgeSchema.sensitive ?? vendorSchema.sensitive,
          ...forgeProperties[wireName],
        }

        return Object.values(override).some((value) => value !== undefined) ? [[wireName, override]] : []
      }),
    )
  }
}

/** Arguments for {@link AliasDefaults}. */
type AliasDefaultsArgs = {
  operation: OasOperation
  /** The keys of one `x-forge-aliases` entry. */
  extensionFields: Record<string, unknown>
}

/**
 * The settings one `x-forge-aliases` entry gives (spec R3a): its native
 * `x-forge-*` keys, else its vendor keys, as for an operation. As in Forge,
 * it takes nothing from the operation's own keys, and an entry without a
 * group or a name is no command.
 */
class AliasDefaults {
  alias: CommandAlias | undefined

  constructor({ operation, extensionFields }: AliasDefaultsArgs) {
    const forge = new ForgeExtensions({ extensionFields })
    const vendor = new OperationVendorExtensions({ extensionFields })
    const group = forge.group ?? vendor.group
    const name = forge.name ?? vendor.name
    const parameters = new ParameterDefaults({ operation, overrides: forge.parameters }).overrides

    this.alias = group === undefined || group.length === 0 || name === undefined || name === '' ? undefined : {
      group: group.join('.'),
      name,
      hidden: forge.hidden,
      availability: forge.availability ?? vendor.availability,
      confirm: forge.confirm,
      epilogue: forge.epilogue,
      parameters: Object.keys(parameters).length > 0 ? parameters : undefined,
    }
  }
}

/** Arguments for {@link CommandAliases}. */
type CommandAliasesArgs = {
  operation: OasOperation
  /** The command's subject enrichment from `skmtc.config.json`. */
  enrichment: CommandEnrichment
}

/**
 * The aliases of an operation (spec R3a): the enrichment's `aliases`, else
 * the document's `x-forge-aliases`. `undefined` when there are none, so the
 * operation is one command. `[]` makes no command, as in Forge.
 */
export class CommandAliases {
  aliases: CommandAlias[] | undefined

  constructor({ operation, enrichment }: CommandAliasesArgs) {
    this.aliases = enrichment?.aliases ??
      new ForgeExtensions({ extensionFields: operation.extensionFields }).aliases?.flatMap((extensionFields) => {
        const { alias } = new AliasDefaults({ operation, extensionFields })

        return alias === undefined ? [] : [alias]
      })
  }
}

/** Arguments for {@link CommandDefaults}. */
type CommandDefaultsArgs = {
  operation: OasOperation
}

/**
 * The settings the document gives one command, as its subject enrichment:
 * the seed that `skmtc describe` reports, for the consumer to fold into
 * `skmtc.config.json` (spec §4.1). This is the port of `forge normalize`: for each
 * setting the native `x-forge-*` key wins over the vendor key that Forge maps
 * to it. There is no skip: which operations to generate is the consumer's
 * choice.
 */
export class CommandDefaults {
  /** `undefined` when the document gives no setting. A setting it does not give is `undefined`, which JSON drops. */
  subject: CommandEnrichment

  constructor({ operation }: CommandDefaultsArgs) {
    const forge = new ForgeExtensions({ extensionFields: operation.extensionFields })
    const vendor = new OperationVendorExtensions({ extensionFields: operation.extensionFields })
    const group = forge.group ?? vendor.group
    const parameters = new ParameterDefaults({ operation, overrides: forge.parameters }).overrides
    const properties = new PropertyDefaults({ operation, overrides: forge.parameters }).overrides

    // The enrichment's group is a dotted string, so a name with a dot in it cannot be written there.
    invariant(
      group?.every((name) => !name.includes('.')) ?? true,
      `group name ${JSON.stringify(group)} has a dot in a name, so it cannot be a dotted group path`,
    )

    const subject = {
      group: group?.join('.'),
      name: forge.name ?? vendor.name,
      hidden: forge.hidden,
      availability: forge.availability ?? vendor.availability,
      confirm: forge.confirm,
      epilogue: forge.epilogue,
      parameters: Object.keys(parameters).length > 0 ? parameters : undefined,
      properties: Object.keys(properties).length > 0 ? properties : undefined,
      aliases: new CommandAliases({ operation, enrichment: undefined }).aliases,
    }

    this.subject = Object.values(subject).some((value) => value !== undefined) ? subject : undefined
  }
}
