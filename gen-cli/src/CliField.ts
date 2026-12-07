import { type Maybe, Nothing, nothing, type OasParameter, type OasSchema } from '@skmtc/core'
import { match, P } from 'ts-pattern'
import { CliWords } from './CliWords.ts'
import type { FromFile, ParameterOverride, PropertyOverride, Scalar } from './enrichments.ts'
import { type ExtensionFieldsArgs, ForgeParameterExtensions, ForgeSchemaExtensions } from './ForgeExtensions.ts'
import { SchemaVendorExtensions } from './VendorExtensions.ts'

/** Where a field's value is sent. */
export type CliLocation = 'path' | 'query' | 'header' | 'body'

/** Everything a field holds, as its subclass works it out. */
type CliFieldValues = {
  wireName: string
  wirePath: string[]
  group: string | undefined
  location: CliLocation
  name: CliWords
  named: boolean
  short: string | undefined
  description: Maybe<string>
  required: boolean
  mandatory: boolean
  deprecated: boolean
  hidden: boolean
  sensitive: boolean
  positional: boolean
  explode: boolean
  sentDefault: Scalar | null | undefined
  shownDefault: unknown
  choices: Scalar[] | undefined
  array: boolean
  fromFile: FromFile | undefined
  conflicts: string[]
  implies: string[]
  schema: OasSchema
  problems: string[]
}

/**
 * One value the CLI sends: a parameter (`CliParameterField`) or a top-level
 * body property (`CliPropertyField`), with its overrides applied (spec R0).
 * Pure.
 */
export class CliField {
  /** The name the API knows it by: a parameter's name, or a body property's path joined with `.` (`location.lat`). */
  wireName: string
  /** Where the value goes in the body: `['location', 'lat']`. A parameter's is its name alone. */
  wirePath: string[]
  /**
   * For a body option inside a nested object, the words of that object's
   * options (`location` for `--location-lat`), so a missing one is reported
   * as cf does: `--location-lat is required when any --location-* flag is
   * set`. `undefined` for a top-level body option and a parameter.
   */
  group: string | undefined
  location: CliLocation
  name: CliWords
  /** Whether the name came from an override, so a clash is an error (spec R15). */
  named: boolean
  short: string | undefined
  /** With no whitespace around it. `nothing` when the field has no description. */
  description: Maybe<string>
  /** Whether the API requires the value. `--schema` prints it. */
  required: boolean
  /** Whether commander requires the option. A body property is never mandatory: `--body` can carry it. */
  mandatory: boolean
  deprecated: boolean
  hidden: boolean
  sensitive: boolean
  positional: boolean
  /** For a query parameter: `a=1&a=2` when true, `a=1,2` when false. OpenAPI's default is true. */
  explode: boolean
  /** Sent when the option is not given (spec R12). */
  sentDefault: Scalar | null | undefined
  /** Shown in help only (spec R12). */
  shownDefault: unknown
  choices: Scalar[] | undefined
  array: boolean
  fromFile: FromFile | undefined
  /** The wire names of the body properties this one cannot be given with (spec R17). */
  conflicts: string[]
  /** The wire names of the body properties a union member with this one requires, as cf's `implies` (spec R17b). */
  implies: string[]
  schema: OasSchema
  /** A sentence for each extension value of the document left out: the command logs it as a warning. */
  problems: string[]

  constructor(values: CliFieldValues) {
    this.wireName = values.wireName
    this.wirePath = values.wirePath
    this.group = values.group
    this.location = values.location
    this.name = values.name
    this.named = values.named
    this.short = values.short
    // Core gives a description as written. The option's help joins it with other parts, so it is trimmed here.
    this.description = Nothing.is(values.description) ? nothing : values.description.trim()
    this.required = values.required
    this.mandatory = values.mandatory
    this.deprecated = values.deprecated
    this.hidden = values.hidden
    this.sensitive = values.sensitive
    this.positional = values.positional
    this.explode = values.explode
    this.sentDefault = values.sentDefault
    this.shownDefault = values.shownDefault
    this.choices = values.choices
    this.array = values.array
    this.fromFile = values.fromFile
    this.conflicts = values.conflicts
    this.implies = values.implies
    this.schema = values.schema
    this.problems = values.problems
  }
}

/** Arguments for {@link CliFieldName}. */
type CliFieldNameArgs = {
  /** The name on the wire: a parameter's name, or a body property's own name. */
  wire: string
  /** The name an override or an extension gives, or `undefined` when there is none. */
  rename: string | undefined
  /** The flag words of the object a nested body property is in: `location`. */
  prefix: CliWords | undefined
}

/**
 * The name of a field's option. As cf: a wire name splits as a flag, a rename
 * as Forge's names do. A nested body property adds its words to the
 * object's: `--location-lat`.
 */
export class CliFieldName {
  words: CliWords
  /** Whether the name came from a rename, so a clash is an error (spec R15). */
  named: boolean

  constructor({ wire, rename, prefix }: CliFieldNameArgs) {
    const own = rename ?? wire

    this.words = new CliWords({
      text: prefix === undefined ? own : `${prefix.kebab} ${own}`,
      split: rename === undefined ? 'flag' : 'forge',
    })
    this.named = rename !== undefined
  }
}

/** Arguments for {@link SchemaDocument}. */
type SchemaDocumentArgs = {
  /** A parameter's or a body property's schema, resolved. */
  schema: OasSchema
}

/**
 * What the document says in a field's schema: a parameter's or a body
 * property's. An override wins over each of these.
 */
class SchemaDocument {
  /** As written. */
  description: Maybe<string>
  deprecated: boolean
  /** `x-forge-sensitive`. */
  sensitive: boolean
  /** Shown in help only (spec R12). `nothing` when the schema has none. */
  shownDefault: unknown
  problems: string[]

  constructor({ schema }: SchemaDocumentArgs) {
    const forgeSchema = new ForgeSchemaExtensions({ extensionFields: schema.extensionFields })

    this.description = schema.description
    this.deprecated = 'deprecated' in schema && schema.deprecated === true
    this.sensitive = forgeSchema.sensitive ?? false
    this.shownDefault = 'default' in schema ? schema.default : nothing
    this.problems = forgeSchema.problems
  }
}

/** Arguments for {@link ParameterDocument}. */
type ParameterDocumentArgs = {
  parameter: OasParameter
}

/**
 * What the document says about one parameter: the parameter, its schema, and
 * the `x-forge-*` extensions on both. An override wins over each of these.
 */
class ParameterDocument {
  /** The parameter's schema, resolved. */
  schema: OasSchema
  /** A cookie parameter is sent in the query. */
  location: CliLocation
  /** `x-forge-parameter-name` on the parameter, or `undefined`. */
  rename: string | undefined
  /** A path parameter is required when the document does not say. */
  required: boolean
  /** The parameter's description, else its schema's, as written. */
  description: Maybe<string>
  deprecated: boolean
  /** `x-forge-sensitive` on the schema. */
  sensitive: boolean
  /** OpenAPI's default is true. */
  explode: boolean
  shownDefault: unknown
  problems: string[]

  constructor({ parameter }: ParameterDocumentArgs) {
    const forgeParameter = new ForgeParameterExtensions({ extensionFields: parameter.extensionFields })

    this.schema = parameter.toSchema().resolve()

    const schemaDocument = new SchemaDocument({ schema: this.schema })

    this.location = match(parameter.location)
      .returnType<CliLocation>()
      .with('path', () => 'path')
      .with('header', () => 'header')
      .otherwise(() => 'query')
    this.rename = forgeParameter.name
    this.required = parameter.required ?? parameter.location === 'path'
    this.description = Nothing.is(parameter.description) ? schemaDocument.description : parameter.description
    this.deprecated = parameter.deprecated ?? false
    this.sensitive = schemaDocument.sensitive
    this.explode = parameter.explode ?? true
    this.shownDefault = schemaDocument.shownDefault
    this.problems = [...forgeParameter.problems, ...schemaDocument.problems]
  }
}

/** Arguments for {@link CliParameterField}. */
type CliParameterFieldArgs = {
  parameter: OasParameter
  /** The merged override for this parameter (spec §4), if any. */
  override: ParameterOverride | undefined
  /** Whether it is the command's subject, a positional unless an override says otherwise (spec R7). */
  subject: boolean
}

/**
 * One parameter. The override from the enrichment or `x-forge-params` wins
 * over what the document says (see {@link ParameterDocument}).
 */
export class CliParameterField extends CliField {
  constructor({ parameter, override = {}, subject }: CliParameterFieldArgs) {
    const document = new ParameterDocument({ parameter })
    const name = new CliFieldName({
      wire: parameter.name,
      rename: override.name ?? document.rename,
      prefix: undefined,
    })
    const required = override.required ?? document.required

    super({
      wireName: parameter.name,
      wirePath: [parameter.name],
      group: undefined,
      location: document.location,
      name: name.words,
      named: name.named,
      short: override.short,
      description: override.description ?? document.description,
      required,
      mandatory: required,
      deprecated: document.deprecated,
      hidden: override.hidden ?? false,
      sensitive: override.sensitive ?? document.sensitive,
      // As cf: a default fills its path segment without a positional, so a parameter with one is an option.
      positional: override.default === undefined && (override.positional ?? subject),
      explode: document.explode,
      sentDefault: override.default,
      shownDefault: document.shownDefault,
      choices: override.choices,
      array: override.array ?? false,
      fromFile: override.fromFile,
      // Only body properties conflict, or need another: two parameters can always go together.
      conflicts: [],
      implies: [],
      schema: document.schema,
      problems: document.problems,
    })
  }
}

/** Arguments for {@link CliPositionalKind}. */
type CliPositionalKindArgs = {
  schema: OasSchema
}

/** Whether a body property's kind can be a positional (spec R17d): a string, a number, or a list of them, as in cf. */
class CliPositionalKind {
  fits: boolean

  constructor({ schema }: CliPositionalKindArgs) {
    this.fits = match(schema)
      .returnType<boolean>()
      .with({ type: P.union('string', 'number', 'integer') }, () => true)
      .with({ type: 'array' }, ({ items }) =>
        match(items.resolve())
          .returnType<boolean>()
          .with({ type: P.union('string', 'number', 'integer') }, () => true)
          .otherwise(() => false))
      .otherwise(() => false)
  }
}

/** Arguments for {@link CliPropertyField}. */
type CliPropertyFieldArgs = {
  /** The property's path in the body: `['location', 'lat']` for a nested one (spec R17). */
  path: string[]
  /** The flag words of the object the property is in, for a nested one: `location`. */
  prefix: CliWords | undefined
  /** The property's schema, resolved. */
  schema: OasSchema
  /** Whether the body schema lists the property in `required`. */
  required: boolean
  /** The override from the `properties` enrichment (spec §4), if any. */
  override: PropertyOverride | undefined
  /** The properties this one cannot be given with, in a union (spec R17). */
  conflicts: string[]
  /** The properties a union member with this one requires (spec R17b). */
  implies: string[]
  /** The enum values of the property across the members of a union, merged, if any. */
  choices: Scalar[] | undefined
}

/**
 * One body property, as a field option (spec R17): a top-level one, or one
 * inside a nested object, whose flag adds its words to the object's
 * (`--location-lat`). The override from the `properties` enrichment wins,
 * then `x-forge-property-name` and `x-forge-sensitive` on the property's
 * schema. The name falls back to Fern's `x-fern-property-name` (see
 * {@link CliPropertyRename}).
 */
export class CliPropertyField extends CliField {
  constructor({ path, prefix, schema, required, override = {}, conflicts, implies, choices }: CliPropertyFieldArgs) {
    const document = new SchemaDocument({ schema })
    const name = new CliFieldName({
      wire: path.at(-1) ?? '',
      rename: new CliPropertyRename({ override, extensionFields: schema.extensionFields }).name,
      prefix,
    })
    // Spec R17d, as cf: only a top-level string, number or list of them can be a positional.
    const positional = override.positional === true && path.length === 1 && new CliPositionalKind({ schema }).fits

    super({
      wireName: path.join('.'),
      wirePath: path,
      group: prefix?.kebab,
      location: 'body',
      name: name.words,
      named: name.named,
      short: override.short,
      description: override.description ?? document.description,
      required: override.required ?? required,
      mandatory: false,
      deprecated: document.deprecated,
      hidden: override.hidden ?? false,
      sensitive: override.sensitive ?? document.sensitive,
      positional,
      explode: true,
      sentDefault: undefined,
      shownDefault: document.shownDefault,
      choices,
      array: false,
      fromFile: override.fromFile,
      conflicts,
      implies,
      schema,
      problems: document.problems,
    })
  }
}

/** Arguments for {@link CliPropertyRename}. */
type CliPropertyRenameArgs = ExtensionFieldsArgs & {
  override: PropertyOverride | undefined
}

/**
 * The name a body property is renamed to, or `undefined` when it keeps its
 * own: the override from the `properties` enrichment, else
 * `x-forge-property-name`, else Fern's `x-fern-property-name` on the
 * property's schema. The seed also copies the Fern name into the
 * enrichment, for top-level properties only; reading it here reaches a
 * property inside a flattened object too (spec R17).
 */
export class CliPropertyRename {
  name: string | undefined

  constructor({ override, extensionFields }: CliPropertyRenameArgs) {
    this.name = override?.name ?? new ForgeSchemaExtensions({ extensionFields }).name ??
      new SchemaVendorExtensions({ extensionFields }).name
  }
}
