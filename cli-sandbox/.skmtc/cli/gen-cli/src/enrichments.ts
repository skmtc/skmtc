import type { Enrichments } from '@skmtc/core'
import * as v from 'valibot'

/** The stage of the API a command is in (spec §4), as `x-forge-availability` writes it. */
export type Availability = 'alpha' | 'beta' | 'preview' | 'generally-available' | 'deprecated' | 'legacy'

export const availabilitySchema: v.GenericSchema<Availability> = v.picklist([
  'alpha',
  'beta',
  'preview',
  'generally-available',
  'deprecated',
  'legacy',
])

/** How an option's value is read from `@path` (spec §4, `fromFile`). */
export type FromFile = 'binary' | 'base64' | 'json'

/** A scalar an override can hold: a default, or one of its choices. */
export type Scalar = string | number | boolean

/** One parameter's overrides, by wire name (spec §4). The keys follow `x-forge-params`. */
export type ParameterOverride = {
  name?: string
  short?: string
  description?: string
  default?: Scalar | null
  hidden?: boolean
  required?: boolean
  choices?: Scalar[]
  array?: boolean
  positional?: boolean
  fromFile?: FromFile
  sensitive?: boolean
}

const scalarSchema: v.GenericSchema<Scalar> = v.union([v.string(), v.number(), v.boolean()])

export const parameterOverrideSchema: v.GenericSchema<ParameterOverride> = v.object({
  name: v.optional(v.string()),
  short: v.optional(v.pipe(v.string(), v.length(1))),
  description: v.optional(v.string()),
  default: v.optional(v.nullable(scalarSchema)),
  hidden: v.optional(v.boolean()),
  required: v.optional(v.boolean()),
  choices: v.optional(v.array(scalarSchema)),
  array: v.optional(v.boolean()),
  positional: v.optional(v.boolean()),
  fromFile: v.optional(v.picklist(['binary', 'base64', 'json'])),
  sensitive: v.optional(v.boolean()),
})

/**
 * One body property's overrides, by the property's path (spec §4). An
 * `x-forge-params` entry that names a body property has the same keys.
 */
export type PropertyOverride = {
  name?: string
  short?: string
  description?: string
  default?: Scalar | null
  /** On an object that is flattened, each option inside it is hidden. */
  hidden?: boolean
  required?: boolean
  choices?: Scalar[]
  fromFile?: FromFile
  sensitive?: boolean
  /**
   * As cf, a top-level body property that is a string, a number or a list
   * of them can be a positional, after the parameters' (spec R17d).
   */
  positional?: boolean
  /**
   * `false`: the property, and everything inside it, has no option. Its
   * value goes in `--body` (spec R17e). A consumer sets it to match another
   * CLI, as the Cloudflare harness does for cf's reading of a `oneOf`.
   */
  option?: boolean
}

const propertyOverrideSchema: v.GenericSchema<PropertyOverride> = v.object({
  name: v.optional(v.string()),
  short: v.optional(v.pipe(v.string(), v.length(1))),
  description: v.optional(v.string()),
  default: v.optional(v.nullable(scalarSchema)),
  hidden: v.optional(v.boolean()),
  required: v.optional(v.boolean()),
  choices: v.optional(v.array(scalarSchema)),
  fromFile: v.optional(v.picklist(['binary', 'base64', 'json'])),
  sensitive: v.optional(v.boolean()),
  positional: v.optional(v.boolean()),
  option: v.optional(v.boolean()),
})

/**
 * One command of an operation with aliases (spec R3a), as Forge reads an
 * `x-forge-aliases` entry. It takes nothing from the operation's own
 * settings.
 */
export type CommandAlias = {
  /** Dotted group path, as `workflows.instances`. */
  group: string
  name: string
  hidden?: boolean
  availability?: Availability
  confirm?: string
  epilogue?: string
  parameters?: Record<string, ParameterOverride>
  properties?: Record<string, PropertyOverride>
}

const commandAliasSchema: v.GenericSchema<CommandAlias> = v.object({
  group: v.pipe(v.string(), v.minLength(1)),
  name: v.pipe(v.string(), v.minLength(1)),
  hidden: v.optional(v.boolean()),
  availability: v.optional(availabilitySchema),
  confirm: v.optional(v.string()),
  epilogue: v.optional(v.string()),
  parameters: v.optional(v.record(v.string(), parameterOverrideSchema)),
  properties: v.optional(v.record(v.string(), propertyOverrideSchema)),
})

/** The subject-scope settings of one command, at `[path][method]` (spec §4). */
export type CommandEnrichment = {
  /** Dotted group path, as `d1.time-travel`. */
  group?: string
  name?: string
  hidden?: boolean
  availability?: Availability
  confirm?: string
  epilogue?: string
  parameters?: Record<string, ParameterOverride>
  properties?: Record<string, PropertyOverride>
  /**
   * When set, the operation is one command for each alias, in place of its
   * own (spec R3a). `[]` makes no command, as in Forge.
   */
  aliases?: CommandAlias[]
} | undefined

const commandEnrichmentSchema: v.GenericSchema<CommandEnrichment> = v.optional(
  v.object({
    group: v.optional(v.string()),
    name: v.optional(v.string()),
    hidden: v.optional(v.boolean()),
    availability: v.optional(availabilitySchema),
    confirm: v.optional(v.string()),
    epilogue: v.optional(v.string()),
    parameters: v.optional(v.record(v.string(), parameterOverrideSchema)),
    properties: v.optional(v.record(v.string(), propertyOverrideSchema)),
    aliases: v.optional(v.array(commandAliasSchema)),
  }),
)

/** A group's help text (spec §4, `groups`). */
export type GroupHelp = {
  description: string
  epilogue?: string
}

/** A parameter that every command fills from one global option, then one environment variable (spec R8). */
export type ContextParameter = {
  option: string
  short?: string
  env: string
  description?: string
}

/** One scope of a {@link ScopeParameter}: the value it sends, and the context parameter that gives the id. */
export type Scope = {
  value: string
  /** The wire name of a context parameter. */
  context: string
}

/**
 * A pair of path parameters that context parameters fill (spec R8a), as cf
 * fills `{account_or_zone}/{account_or_zone_id}`: one takes the name of a
 * scope, the other the value of that scope's context parameter.
 */
export type ScopeParameter = {
  /** The wire name of the path parameter that takes the context value. */
  id: string
  /**
   * In order. The first is the default. Another is used only when its
   * context option is on the command line: its environment variable is not
   * read.
   */
  scopes: Scope[]
}

/**
 * The environment variables of one security scheme (spec R28), where the
 * default names do not fit. Only the keys of the scheme's kind are read.
 */
export type AuthOverride = {
  /** A bearer token, OAuth 2, OpenID Connect or an API key. */
  env?: string
  /** HTTP basic. */
  usernameEnv?: string
  /** HTTP basic. */
  passwordEnv?: string
}

/** The generator-scope settings, at `skmtc.config.json` `[id]._generator` (spec §4). */
export type GeneratorEnrichment = {
  bin?: string
  /** The program's help text, in place of the document's `info.description` (spec R25). */
  description?: string
  envPrefix?: string
  /** By wire name. */
  contextParameters?: Record<string, ContextParameter>
  /** By the wire name of the path parameter that takes the scope's value. */
  scopeParameters?: Record<string, ScopeParameter>
  /** By dotted group path. */
  groups?: Record<string, GroupHelp>
  /** By scheme name under `components.securitySchemes`. */
  auth?: Record<string, AuthOverride>
  /**
   * Replaces the `security` of the document and of every operation (spec
   * R28): alternatives, each a list of scheme names that are sent together.
   */
  security?: string[][]
} | undefined

export const generatorEnrichmentSchema: v.GenericSchema<GeneratorEnrichment> = v.optional(
  v.object({
    bin: v.optional(v.string()),
    description: v.optional(v.string()),
    envPrefix: v.optional(v.string()),
    contextParameters: v.optional(
      v.record(
        v.string(),
        v.object({
          option: v.string(),
          short: v.optional(v.pipe(v.string(), v.length(1))),
          env: v.string(),
          description: v.optional(v.string()),
        }),
      ),
    ),
    scopeParameters: v.optional(
      v.record(
        v.string(),
        v.object({
          id: v.string(),
          scopes: v.pipe(
            v.array(v.object({ value: v.string(), context: v.string() })),
            v.minLength(1),
          ),
        }),
      ),
    ),
    groups: v.optional(
      v.record(v.string(), v.object({ description: v.string(), epilogue: v.optional(v.string()) })),
    ),
    auth: v.optional(
      v.record(
        v.string(),
        v.object({
          env: v.optional(v.string()),
          usernameEnv: v.optional(v.string()),
          passwordEnv: v.optional(v.string()),
        }),
      ),
    ),
    security: v.optional(v.array(v.array(v.string()))),
  }),
)

export type EnrichmentSchema = Enrichments<CommandEnrichment, GeneratorEnrichment>

const enrichmentSchema: v.GenericSchema<EnrichmentSchema> = v.object({
  subject: commandEnrichmentSchema,
  generator: generatorEnrichmentSchema,
  stack: v.undefined(),
})

export const toEnrichmentSchema = (): v.GenericSchema<EnrichmentSchema> => enrichmentSchema
