import * as v from 'valibot'
import { checkExtensions } from './checkExtensions.ts'
import { type Availability, availabilitySchema, type ParameterOverride, type PropertyOverride } from './enrichments.ts'

/** An `x-forge-params` entry, as Forge writes it: `fromFile` is `false` or `{ format }`. */
const forgeParameterSchema: v.GenericSchema<unknown, ParameterOverride> = v.pipe(
  v.object({
    description: v.optional(v.string()),
    default: v.optional(v.nullable(v.union([v.string(), v.number(), v.boolean()]))),
    hidden: v.optional(v.boolean()),
    required: v.optional(v.boolean()),
    choices: v.optional(v.array(v.union([v.string(), v.number(), v.boolean()]))),
    array: v.optional(v.boolean()),
    positional: v.optional(v.boolean()),
    fromFile: v.optional(
      v.union([v.literal(false), v.object({ format: v.picklist(['binary', 'base64', 'json']) })]),
    ),
  }),
  v.transform(({ fromFile, ...rest }) => ({ ...rest, fromFile: fromFile === false ? undefined : fromFile?.format })),
)

/** A group name: a dotted string, or one name for each level. Array elements are not split. */
export const groupNameSchema: v.GenericSchema<unknown, string[]> = v.union([
  v.pipe(v.string(), v.transform((name) => name.split('.'))),
  v.array(v.string()),
])

/** The `x-forge-*` keys of an Operation Object that this generator reads (spec §4). */
const forgeOperationSchema = v.object({
  'x-forge-group-name': v.optional(groupNameSchema),
  'x-forge-method-name': v.optional(v.string()),
  'x-forge-hidden': v.optional(v.boolean()),
  'x-forge-availability': v.optional(availabilitySchema),
  'x-forge-require-confirmation': v.optional(v.string()),
  'x-forge-epilogue': v.optional(v.string()),
  'x-forge-params': v.optional(v.record(v.string(), forgeParameterSchema)),
  // As Forge: an element that is not an object is no alias.
  'x-forge-aliases': v.optional(
    v.pipe(
      v.array(v.unknown()),
      v.transform((aliases) => aliases.filter(isExtensionRecord)),
    ),
  ),
})

/**
 * The `x-forge-params` entries that name a body property, not a parameter,
 * as property overrides (spec R17d). As cf, only `positional` and the
 * positional's description are read.
 */
export const toForgePropertyOverrides = (
  { parameters, parameterNames }: ForgePropertyOverridesArgs,
): Record<string, PropertyOverride> =>
  Object.fromEntries(
    Object.entries(parameters).flatMap(([name, { positional, description }]) =>
      parameterNames.includes(name) || positional !== true ? [] : [[name, { positional, description }]]
    ),
  )

/** Arguments for {@link toForgePropertyOverrides}. */
type ForgePropertyOverridesArgs = {
  /** `x-forge-params`, by name. */
  parameters: Record<string, ParameterOverride>
  /** The names of the operation's parameters. */
  parameterNames: string[]
}

/** Whether an `x-forge-aliases` element is an object of keys, as an Operation Object's extensions are. */
const isExtensionRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Arguments for {@link ForgeExtensions}. */
type ForgeExtensionsArgs = {
  /** An Operation Object's extensions, or one `x-forge-aliases` entry. */
  extensionFields: Record<string, unknown> | undefined
}

/**
 * The operation's `x-forge-*` extensions, checked. A value of the wrong type
 * is left out and named in `problems`: the document is external data, and
 * the command logs it as a warning. Forge treats it as an error; here a bad
 * value must not stop generation. Other keys are ignored, `x-forge-skip`
 * too: which operations to generate is the consumer's choice, in
 * `skmtc.config.json` (spec §4).
 */
export class ForgeExtensions {
  group: string[] | undefined
  name: string | undefined
  hidden: boolean | undefined
  availability: Availability | undefined
  confirm: string | undefined
  epilogue: string | undefined
  /** By parameter name. */
  parameters: Record<string, ParameterOverride>
  /** `x-forge-aliases`: the keys of each alias (spec R3a). */
  aliases: Record<string, unknown>[] | undefined
  /** A sentence for each value left out. */
  problems: string[]

  constructor({ extensionFields }: ForgeExtensionsArgs) {
    const { values: extensions, problems } = checkExtensions(forgeOperationSchema, extensionFields)

    this.problems = problems

    this.group = extensions['x-forge-group-name']
    this.name = extensions['x-forge-method-name']
    this.hidden = extensions['x-forge-hidden']
    this.availability = extensions['x-forge-availability']
    this.confirm = extensions['x-forge-require-confirmation']
    this.epilogue = extensions['x-forge-epilogue']
    this.parameters = extensions['x-forge-params'] ?? {}
    this.aliases = extensions['x-forge-aliases']
  }
}

/** Arguments for the classes that read the `x-` keys of one Parameter or Schema Object. */
export type ExtensionFieldsArgs = {
  extensionFields: Record<string, unknown> | undefined
}

/** The `x-forge-*` keys of a Parameter Object that this generator reads. */
const forgeParameterKeysSchema = v.object({ 'x-forge-parameter-name': v.optional(v.string()) })

/** The `x-forge-*` keys of a Parameter Object, checked (spec §4). */
export class ForgeParameterExtensions {
  name: string | undefined
  /** A sentence for each value left out. */
  problems: string[]

  constructor({ extensionFields }: ExtensionFieldsArgs) {
    const { values, problems } = checkExtensions(forgeParameterKeysSchema, extensionFields)

    this.name = values['x-forge-parameter-name']
    this.problems = problems
  }
}

/** The `x-forge-*` keys of a parameter's or a property's schema that this generator reads. */
const forgeSchemaKeysSchema = v.object({
  'x-forge-sensitive': v.optional(v.boolean()),
  'x-forge-property-name': v.optional(v.string()),
})

/** The `x-forge-*` keys of a parameter's or a property's schema, checked (spec §4). */
export class ForgeSchemaExtensions {
  /** `x-forge-property-name`: read on body properties only. */
  name: string | undefined
  sensitive: boolean | undefined
  /** A sentence for each value left out. */
  problems: string[]

  constructor({ extensionFields }: ExtensionFieldsArgs) {
    const { values: keys, problems } = checkExtensions(forgeSchemaKeysSchema, extensionFields)

    this.name = keys['x-forge-property-name']
    this.sensitive = keys['x-forge-sensitive']
    this.problems = problems
  }
}
