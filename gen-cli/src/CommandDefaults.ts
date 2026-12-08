import type { OasOperation } from '@skmtc/core'
import invariant from 'tiny-invariant'
import { CliRequestBody } from './CliRequestBody.ts'
import type { CommandDocument } from './CommandDocument.ts'
import type { CommandEnrichment, ParameterOverride, PropertyOverride } from './enrichments.ts'
import { ParameterKeys, SchemaKeys } from './VendorExtensions.ts'

/** Arguments for the functions that write what the document says about one command as an enrichment. */
type CommandDefaultsArgs = {
  operation: OasOperation
  /** What the document says about the command: the operation's own, or one of its aliases. */
  document: CommandDocument
}

/**
 * The parameter overrides the document gives, by wire name: the
 * `x-forge-params` entry, then the name and `sensitive` that the keys of the
 * parameter and of its schema give. `undefined` when there are none, which
 * JSON drops.
 */
const toParameterDefaults = (
  { operation, document }: CommandDefaultsArgs,
): Record<string, ParameterOverride> | undefined => {
  const entries = operation.toParams(['path', 'query', 'header']).flatMap((parameter) => {
    const override: ParameterOverride = {
      ...document.parameters[parameter.name],
      name: new ParameterKeys({ extensionFields: parameter.extensionFields }).name,
      sensitive: new SchemaKeys({ extensionFields: parameter.toSchema().resolve().extensionFields }).sensitive,
    }

    return Object.values(override).some((value) => value !== undefined) ? [[parameter.name, override]] : []
  })

  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

/**
 * The body property overrides the document gives, by property path: for each
 * field option (spec R17, R18), the name and `sensitive` that the keys of the
 * property's schema give, then the `x-forge-params` entries that name a body
 * property (spec R17d). Such an entry can name an object that is flattened,
 * which is no field option itself. `undefined` when there are none, which
 * JSON drops.
 */
const toPropertyDefaults = (
  { operation, document }: CommandDefaultsArgs,
): Record<string, PropertyOverride> | undefined => {
  const schemaKeys = Object.fromEntries(
    new CliRequestBody({ operation, overrides: {} }).fields.map(({ wireName, schema }) => {
      const { name, sensitive } = new SchemaKeys({ extensionFields: schema.extensionFields })

      return [wireName, { name, sensitive }]
    }),
  )
  const paths = [...new Set([...Object.keys(schemaKeys), ...Object.keys(document.properties)])]
  const entries = paths.flatMap((path) => {
    const override: PropertyOverride = { ...schemaKeys[path], ...document.properties[path] }

    return Object.values(override).some((value) => value !== undefined) ? [[path, override]] : []
  })

  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

/**
 * What the document says about one command, as its subject enrichment: the
 * enrichment defaults that `skmtc describe` reports (spec §4.1). The consumer
 * edits them in `skmtc.config.json`, where each setting wins over the
 * document's (spec R0). There is no skip: which operations to generate is
 * the consumer's choice. `undefined` when the document gives no setting. A
 * setting it does not give is `undefined`, which JSON drops.
 */
export const toCommandDefaults = ({ operation, document }: CommandDefaultsArgs): CommandEnrichment => {
  const { group, name, hidden, availability, confirm, epilogue } = document

  // The enrichment's group is a dotted string, so a name with a dot in it cannot be written there.
  invariant(
    group?.every((level) => !level.includes('.')) ?? true,
    `group name ${JSON.stringify(group)} has a dot in a name, so it cannot be a dotted group path`,
  )

  const subject = {
    group: group?.join('.'),
    name,
    hidden,
    availability,
    confirm,
    epilogue,
    parameters: toParameterDefaults({ operation, document }),
    properties: toPropertyDefaults({ operation, document }),
    // An alias has the same keys, so its enrichment is written the same way.
    aliases: document.aliases?.flatMap((alias) => {
      const { group, name, ...settings } = toCommandDefaults({ operation, document: alias }) ?? {}

      return group === undefined || name === undefined ? [] : [{ ...settings, group, name }]
    }),
  }

  return Object.values(subject).some((value) => value !== undefined) ? subject : undefined
}
