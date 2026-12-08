import {
  type CustomValue,
  isEmpty,
  type Maybe,
  nothing,
  type OasObject,
  type OasOperation,
  type OasRef,
  type OasRequestBody,
  type OasSchema,
  type OasUnion,
} from '@skmtc/core'
import { match, P } from 'ts-pattern'
import { CliFieldName, CliPropertyField, CliPropertyRename } from './CliField.ts'
import type { CliWords } from './CliWords.ts'
import type { PropertyOverride, Scalar } from './enrichments.ts'

/** How the CLI builds a body of one media type (spec R19). */
export type CliBodyKind = 'json' | 'form' | 'multipart' | 'raw'

/** One media type the operation takes, and how the CLI builds it. */
export type CliBodyMedia = {
  mediaType: string
  kind: CliBodyKind
}

/** Arguments for {@link CliBodyMediaKind}. */
type CliBodyMediaKindArgs = {
  mediaType: string
}

/** The kind of one media type (spec R19), or `undefined` when the CLI cannot build it. */
class CliBodyMediaKind {
  kind: CliBodyKind | undefined

  constructor({ mediaType }: CliBodyMediaKindArgs) {
    const lower = mediaType.toLowerCase()

    this.kind = match(lower)
      .returnType<CliBodyKind | undefined>()
      .with(P.when((type) => /^application\/(.+\+)?json$/.test(type)), () => 'json')
      .with('application/x-www-form-urlencoded', () => 'form')
      .with('multipart/form-data', () => 'multipart')
      .with('application/octet-stream', () => 'raw')
      .with(P.string.startsWith('text/'), () => 'raw')
      .otherwise(() => undefined)
  }
}

/** One property of a body schema: its name and its schema. */
type BodyProperty = [string, OasSchema | OasRef<'schema'> | CustomValue]

/**
 * A property's schema in one member of a union body (spec R17a), or in an
 * object body (member 0), and, for each step of its path from the body,
 * whether that member's object requires the key there.
 */
type PropertyVersion = {
  /** The index of the member in the union body. */
  member: number
  schema: OasSchema | OasRef<'schema'> | CustomValue
  steps: boolean[]
  /**
   * The schemas an object child takes its properties from: `schema` alone, or,
   * in a union property (R17b), the property's schema in each of that union's
   * members, together, as cf's `deepMergeObjects` does:
   * `--source-secret-client-email` in `r2 super-slurper jobs create` is in the
   * GCS member's `secret` only.
   */
  alternatives: (OasSchema | OasRef<'schema'> | CustomValue)[]
}

/** One field option, with its property's version in each member that has its whole path. */
type CliLeaf = {
  wire: string
  path: string[]
  /** Whether the body requires it (`required` of {@link CliPropertyFieldsArgs}). */
  required: boolean
  versions: PropertyVersion[]
}

/** What the members of a union body give one field option, besides what its top-level property gives (spec R17a). */
type LeafConstraint = {
  /** The wire names of the options that no member has together with this one. */
  conflicts: string[]
  /** The wire names of the options every member with this one requires (cf's `implies`). */
  implies: string[]
}

/** One property of a body schema, and what the members of the body say about it. */
type BodyPropertyShape = {
  name: string
  /** Its schema in the first member that has it. */
  schema: OasSchema | OasRef<'schema'> | CustomValue
  /** Whether every member requires it. */
  required: boolean
  /** The properties that no member has together with it (spec R17). */
  conflicts: string[]
  /** The enum values that the members of a union give the property, merged, if any. */
  choices: Scalar[] | undefined
  /**
   * The properties that every member with it requires, when not every member
   * requires them (cf's `implies`): Cloudflare's automatic platform
   * optimization setting needs all six of its values.
   */
  implies: string[]
  /** Its schema in each member that has it. */
  versions: PropertyVersion[]
}

/** The properties of a body schema, with what it requires and what cannot go together. */
type BodyPropertiesShape = {
  properties: BodyPropertyShape[]
  /** Whether the body is a union: its options then conflict and imply by their members (spec R17a). */
  union: boolean
  /** Whether a member requires a property, so the members are distinct shapes whose options conflict. */
  distinct: boolean
}

/** Arguments for {@link CliObjectMember}. */
type CliObjectMemberArgs = {
  /** A member of a union body, or the body itself, resolved. */
  schema: OasSchema
}

/** The properties of one object schema, and the names it requires. */
type ObjectMemberShape = {
  properties: BodyProperty[]
  required: readonly string[]
}

/** The properties and required names of an object schema. Any other schema has none. */
class CliObjectMember {
  properties: BodyProperty[]
  required: readonly string[]

  constructor({ schema }: CliObjectMemberArgs) {
    const shape = match(schema)
      .returnType<ObjectMemberShape>()
      .with({ type: 'object' }, (object) => ({
        properties: Object.entries(object.properties),
        required: object.required,
      }))
      .otherwise(() => ({ properties: [], required: [] }))

    this.properties = shape.properties
    this.required = shape.required
  }
}

/** Arguments for {@link CliUnionMembers}. */
type CliUnionMembersArgs = {
  union: OasUnion
  /** How many unions this one is inside. */
  depth: number
}

/**
 * The members of a union body, with each nested union replaced by its own
 * members: a `oneOf` of `oneOf`s is one choice among all of them, as in
 * Cloudflare's DNS record bodies. The depth stops at 3, as cf's generator
 * stops, so a schema that refers to itself ends.
 */
export class CliUnionMembers {
  members: OasSchema[]

  constructor({ union, depth }: CliUnionMembersArgs) {
    this.members = union.members.flatMap((member) =>
      match(member.resolve())
        .returnType<OasSchema[]>()
        .with({ type: 'union' }, (nested) =>
          depth < 3 ? new CliUnionMembers({ union: nested, depth: depth + 1 }).members : [])
        .otherwise((schema) => [schema])
    )
  }
}

/** Arguments for {@link CliMergedChoices}. */
type CliMergedChoicesArgs = {
  /** The property's name. */
  name: string
  members: CliObjectMember[]
}

/**
 * The enum values of one property across the members of a union, merged, as
 * cf's `mergeEnumSchemas` merges them: Cloudflare's DNS record `type` is `A`
 * in one member and `AAAA` in another. `undefined` when fewer than two
 * members have the property, or when one of them does not give a string enum.
 */
class CliMergedChoices {
  choices: Scalar[] | undefined

  constructor({ name, members }: CliMergedChoicesArgs) {
    const enums = members.flatMap((member) => member.properties.filter(([property]) => property === name))
      .map(([, schema]) =>
        match(schema.resolve())
          .returnType<Scalar[] | undefined>()
          .with({ type: 'string', enums: { inner: P.array() } }, (string) =>
            string.enums.inner.flatMap((value) => value === null ? [] : [value]))
          .otherwise(() =>
            undefined
          )
      )

    this.choices = enums.length > 1 && enums.every((values) => values !== undefined)
      ? [...new Set(enums.flatMap((values) => values ?? []))]
      : undefined
  }
}

/** Arguments for {@link CliUnionProperties}. */
type CliUnionPropertiesArgs = {
  /** The members of a `oneOf` or `anyOf` body: core parses both as one union. */
  members: CliObjectMember[]
}

/**
 * The properties of a union body, as cf's generator reads them: every
 * property of every object member, with the schema of the first member that
 * has it, and the enum values of all of them. A property is required only
 * when every member requires it. When a member requires a property, the
 * members are distinct shapes, so two properties that no member has together
 * conflict.
 */
class CliUnionProperties {
  shape: BodyPropertiesShape

  constructor({ members }: CliUnionPropertiesArgs) {
    const properties = members
      .flatMap((member) => member.properties)
      .filter(([name], index, all) => all.findIndex(([other]) => other === name) === index)
    const names = properties.map(([name]) => name)
    const distinct = members.some((member) => member.required.length > 0)
    const required = names.filter((name) => members.every((member) => member.required.includes(name)))
    const containing = (name: string): CliObjectMember[] =>
      members.filter((member) => member.properties.some(([property]) => property === name))

    this.shape = {
      properties: properties.map(([name, schema]) => {
        const together = containing(name)

        return {
          name,
          schema,
          required: required.includes(name),
          conflicts: distinct
            ? names.filter((other) =>
              other !== name && !together.some((member) => member.properties.some(([property]) => property === other))
            )
            : [],
          choices: new CliMergedChoices({ name, members }).choices,
          implies: names.filter((other) =>
            other !== name && !required.includes(other) && together.every((member) => member.required.includes(other))
          ),
          versions: members.flatMap((member, index) =>
            member.properties.filter(([property]) => property === name).map(([, version]) => ({
              member: index,
              schema: version,
              steps: [member.required.includes(name)],
              alternatives: [version],
            }))
          ),
        }
      }),
      union: true,
      distinct,
    }
  }
}

/** Arguments for {@link CliBodyProperties}. */
type CliBodyPropertiesArgs = {
  /** The body schema of the default media type, resolved, or `undefined` for a raw body. */
  schema: OasSchema | undefined
}

/**
 * The properties of an object body, or of a union of objects. Any other body
 * has none, so it takes `--body` only (spec R18).
 */
class CliBodyProperties {
  shape: BodyPropertiesShape

  constructor({ schema }: CliBodyPropertiesArgs) {
    this.shape = match(schema)
      .returnType<BodyPropertiesShape>()
      .with({ type: 'union' }, (union) =>
        new CliUnionProperties({
          members: new CliUnionMembers({ union, depth: 0 }).members.map((schema) => new CliObjectMember({ schema })),
        }).shape)
      .with({ type: 'object' }, (object) => {
        const member = new CliObjectMember({ schema: object })

        return {
          properties: member.properties.map(([name, schema]) => {
            const required = member.required.includes(name)

            return {
              name,
              schema,
              required,
              conflicts: [],
              choices: undefined,
              implies: [],
              versions: [{ member: 0, schema, steps: [required], alternatives: [schema] }],
            }
          }),
          union: false,
          distinct: false,
        }
      })
      .otherwise(() => ({ properties: [], union: false, distinct: false }))
  }
}

/** Arguments for {@link CliLeafConstraints}. */
type CliLeafConstraintsArgs = {
  leaves: CliLeaf[]
  /** Whether a member requires a property, so that options of different members conflict. */
  distinct: boolean
  /** The union's properties, each with the members that have it. */
  properties: BodyPropertyShape[]
  /**
   * Where the union's properties are in each option's path: 0 for a union
   * body, the property's depth for a union property (R17b), so the property
   * of an option is the one with the name at that segment.
   */
  depth: number
}

/** Two sets of constraints by wire name, together: the body's, and a union property's own. */
const mergeConstraints = (
  a: Record<string, LeafConstraint>,
  b: Record<string, LeafConstraint>,
): Record<string, LeafConstraint> => {
  const all = [...Object.entries(a), ...Object.entries(b)]

  return Object.fromEntries(all.map(([wire]) => {
    const own = all.filter(([other]) => other === wire).map(([, constraint]) => constraint)

    return [wire, {
      conflicts: [...new Set(own.flatMap(({ conflicts }) => conflicts))],
      implies: [...new Set(own.flatMap(({ implies }) => implies))],
    }]
  }))
}

/** How many steps two paths share from the body: `location.lat` and `location.long` share 1. */
const toSharedSteps = (path: string[], other: string[]): number => {
  const index = path.findIndex((key, step) => other[step] !== key)

  return index === -1 ? path.length : index
}

/**
 * What the members of a union body give each field option, as cf's generator
 * reads them (`oneOfConstraints`, `hasProperty`, `requiredProperty`): by the
 * members that have the option's whole path, not only its top-level property.
 * When the members are distinct shapes, two options that no member has
 * together conflict. An option needs another one that the body does not
 * require when every member with the first requires the second, at each step
 * after the objects they share: an object the first one is inside is given.
 * Cloudflare's `hyperdrive create`: `--integration-provider` is in the
 * "with integration" member only, so it conflicts with `--origin-host` and
 * needs `--integration-database-name`.
 *
 * Only an option in fewer members than its top-level property gets them, or
 * one whose top-level property only some members have (`from` in Cloudflare's
 * workflow restart: `--from-count` needs `--from-name`). The top-level
 * property gives the others their conflicts (CliUnionProperties). An option
 * inside an object that each member has alike needs the object's required
 * options by the body check (R36: "required when any --viewport-* flag is
 * set"), as cf's group check does, not by `implies`.
 */
class CliLeafConstraints {
  byWire: Record<string, LeafConstraint>

  constructor({ leaves, distinct, properties, depth }: CliLeafConstraintsArgs) {
    const toMembers = (versions: PropertyVersion[]): Set<number> => new Set(versions.map(({ member }) => member))
    /** The members that have the option's property. */
    const toTopMembers = (leaf: CliLeaf): Set<number> =>
      toMembers(properties.filter(({ name }) => name === leaf.path[depth]).flatMap(({ versions }) => versions))
    // By members, not versions: a union property gives a member one version for each of its own members.
    const isMemberSpecific = (leaf: CliLeaf): boolean => toMembers(leaf.versions).size < toTopMembers(leaf).size
    const memberCount = toMembers(properties.flatMap(({ versions }) => versions)).size
    // An option whose top-level property only some members have, as `from` in Cloudflare's
    // workflow restart. One that every member has is checked by its object's group (R36).
    const isInSomeMembers = (leaf: CliLeaf): boolean => toTopMembers(leaf).size < memberCount

    this.byWire = Object.fromEntries(
      leaves.filter((leaf) => isMemberSpecific(leaf) || isInSomeMembers(leaf)).map((leaf) => {
        const members = leaf.versions.map(({ member }) => member)
        const others = leaves.filter(({ wire }) => wire !== leaf.wire)
        const needs = (other: CliLeaf): boolean => {
          const shared = toSharedSteps(leaf.path, other.path)

          // Every version of a member, as a union property gives one for each of its own members.
          return !other.required && members.every((member) => {
            const own = other.versions.filter((version) => version.member === member)

            return own.length > 0 && own.every((version) => version.steps.slice(shared).every(Boolean))
          })
        }

        return [leaf.wire, {
          // Only an option in fewer members than its top-level property: the property gives the others theirs.
          conflicts: distinct && isMemberSpecific(leaf)
            ? others.filter((other) => !other.versions.some(({ member }) => members.includes(member))).map(({ wire }) =>
              wire
            )
            : [],
          // As cf: an optional object that the option is inside is given.
          implies: others.filter(needs).map(({ wire }) => wire),
        }]
      }),
    )
  }
}

/** What the CLI builds from a body's default media type. */
type BodyContent = {
  /**
   * The schema of the default media type, as the document gives it (a `$ref`
   * stays a `$ref`), for the body check (spec R36). `undefined` for a raw
   * body or none.
   */
  schema: OasSchema | OasRef<'schema'> | undefined
  fields: CliPropertyField[]
  /** The multipart form a raw body can also be sent as, with its parts as field options (spec R19a). */
  parts: CliRawParts | undefined
}

/** Arguments for the {@link BodyContent} classes. */
type BodyContentArgs = {
  requestBody: OasRequestBody
  /** The default media type. */
  media: CliBodyMedia
  mediaTypes: CliBodyMedia[]
  /** The names of the operation's parameters: a property with one of them has no option (R18). */
  parameterNames: Set<string>
  overrides: Record<string, PropertyOverride>
}

/** An operation with no body, or none the CLI can build. */
class NoBodyContent implements BodyContent {
  schema = undefined
  fields: CliPropertyField[] = []
  parts = undefined
}

/** Arguments for {@link BodyFieldOptions}. */
type BodyFieldOptionsArgs = {
  /** The body schema of the default media type, resolved. */
  schema: OasSchema | undefined
  parameterNames: Set<string>
  overrides: Record<string, PropertyOverride>
  /** Whether an object property gets an option for each property inside it. */
  flatten: boolean
}

/**
 * The field options of a body schema (spec R17). Spec R18, as cf: a property
 * with the name of a parameter has no option; it is set with `--body`.
 *
 * Spec R17a: in a union body, each option conflicts and needs by the members
 * that have its whole path. The first pass finds the options; the second
 * gives each what its members say.
 */
class BodyFieldOptions {
  fields: CliPropertyField[]

  constructor({ schema, parameterNames, overrides, flatten }: BodyFieldOptionsArgs) {
    const shape = new CliBodyProperties({ schema }).shape
    const properties = shape.properties.filter(({ name }) => !parameterNames.has(name))
    const toParts = (constraints: Record<string, LeafConstraint>): CliPropertyFields[] =>
      properties.map(({ name, versions, required, conflicts, implies, choices }) =>
        new CliPropertyFields({
          name,
          path: [name],
          prefix: undefined,
          versions,
          required,
          overrides,
          conflicts,
          implies,
          choices,
          constraints,
          flatten,
        })
      )
    const first = toParts({})
    const parts = shape.union
      ? toParts(
        new CliLeafConstraints({
          leaves: first.flatMap(({ leaves }) => leaves),
          distinct: shape.distinct,
          properties: shape.properties,
          depth: 0,
        }).byWire,
      )
      : first

    this.fields = parts.flatMap(({ fields }) => fields)
  }
}

/** A JSON, form or multipart body: its schema, and the field options of its properties. */
class SchemaBodyContent implements BodyContent {
  schema: OasSchema | OasRef<'schema'> | undefined
  fields: CliPropertyField[]
  parts = undefined

  constructor({ requestBody, media, parameterNames, overrides }: BodyContentArgs) {
    this.schema = requestBody.toSchema(media.mediaType)
    this.fields = new BodyFieldOptions({
      schema: this.schema?.resolve(),
      parameterNames,
      overrides,
      // Spec R19, as cf: a multipart part is not flattened.
      flatten: media.kind !== 'multipart',
    }).fields
  }
}

/** The multipart form a raw body can also be sent as (spec R19a). */
export type CliRawParts = {
  /** The form's media type: `multipart/form-data`. */
  mediaType: string
  /** The part that takes `--body`: the one whose schema is the raw body's. */
  payload: string
}

/** Arguments for {@link RawForm}. */
type RawFormArgs = Omit<BodyContentArgs, 'parameterNames' | 'overrides'>

/**
 * As cf (`kv keys put --metadata`): the `multipart/form-data` form that a raw
 * body can also be sent as, when the form has the raw body's schema as one
 * part (the same `$ref`). That part is the payload, which `--body` gives.
 */
class RawForm {
  /** `undefined` when the operation takes no such form. */
  parts: CliRawParts | undefined
  /** The form's other parts. None when there is no such form. */
  others: BodyProperty[]

  constructor({ requestBody, media, mediaTypes }: RawFormArgs) {
    const multipart = mediaTypes.find(({ kind }) => kind === 'multipart')
    const rawSchema = requestBody.toSchema(media.mediaType)
    const properties = match(multipart === undefined ? undefined : requestBody.toSchema(multipart.mediaType)?.resolve())
      .returnType<BodyProperty[]>()
      .with({ type: 'object' }, ({ properties }) => Object.entries(properties))
      .otherwise(() => [])
    const payload = properties.find(([, schema]) =>
      rawSchema?.isRef() === true && schema.isRef() && schema.$ref === rawSchema.$ref
    )?.[0]

    this.parts = multipart === undefined || payload === undefined
      ? undefined
      : { mediaType: multipart.mediaType, payload }
    this.others = this.parts === undefined ? [] : properties.filter(([name]) => name !== payload)
  }
}

/**
 * A raw body: `--body` takes a file or stdin, and there is no schema to check.
 * The other parts of its {@link RawForm} are field options. Given with one of
 * them, `--body` is the payload part, and the CLI sends the form (spec R19a).
 */
class RawBodyContent implements BodyContent {
  schema = undefined
  fields: CliPropertyField[]
  parts: CliRawParts | undefined

  constructor({ requestBody, media, mediaTypes, parameterNames, overrides }: BodyContentArgs) {
    const form = new RawForm({ requestBody, media, mediaTypes })

    this.parts = form.parts
    this.fields = form.others.flatMap(([name, schema]) => {
      const option = parameterNames.has(name)
        ? undefined
        : new PropertyOptionSchema({ name, schema, override: overrides[name], multipartPart: false }).schema

      // A part is text, so any value goes: JSON or text, as cf's `resolveFileToken` reads it.
      return match(option)
        .returnType<CliPropertyField[]>()
        .with(P.union(undefined, { type: 'custom' }), () => [])
        .otherwise((resolved) => [
          new CliPropertyField({
            name,
            path: [name],
            prefix: undefined,
            schema: resolved,
            required: false,
            override: overrides[name],
            conflicts: [],
            implies: [],
            choices: undefined,
          }),
        ])
    })
  }
}

/** Arguments for {@link BodyContentChoice}. */
type BodyContentChoiceArgs = Omit<BodyContentArgs, 'requestBody' | 'media'> & {
  requestBody: OasRequestBody | undefined
  /** The default media type, or `undefined` when the CLI can build none. */
  media: CliBodyMedia | undefined
}

/** Selects what the CLI builds from the default media type, once: a schema, a raw body, or nothing. */
class BodyContentChoice {
  content: BodyContent

  constructor({ requestBody, media, ...rest }: BodyContentChoiceArgs) {
    this.content = match({ requestBody, media })
      .returnType<BodyContent>()
      .with(
        { requestBody: P.nonNullable, media: { kind: 'raw' } },
        (known) => new RawBodyContent({ ...rest, ...known }),
      )
      .with(
        { requestBody: P.nonNullable, media: P.nonNullable },
        (known) => new SchemaBodyContent({ ...rest, ...known }),
      )
      .otherwise(() => new NoBodyContent())
  }
}

/** Arguments for {@link BodyDocument}. */
type BodyDocumentArgs = {
  operation: OasOperation
}

/** What an operation with no body says about it. */
const NO_BODY = { content: {}, required: false, description: nothing }

/** What the document says about the operation's body. An operation with no body has no media type. */
class BodyDocument {
  /** `undefined` when the operation has no body. */
  requestBody: OasRequestBody | undefined
  /** The media types of the body, in declared order. */
  mediaTypes: string[]
  required: boolean
  description: Maybe<string>

  constructor({ operation }: BodyDocumentArgs) {
    this.requestBody = operation.requestBody?.resolve()

    const { content, required, description } = this.requestBody ?? NO_BODY

    this.mediaTypes = Object.keys(content)
    this.required = required ?? false
    this.description = description
  }
}

/** Arguments for {@link BodyMediaTypes}. */
type BodyMediaTypesArgs = {
  /** The media types of the body, in declared order. */
  names: string[]
}

/**
 * The media types of a body that the CLI can build, in declared order, and
 * the default: the first JSON type, else the first (spec R19, R20).
 */
class BodyMediaTypes {
  mediaTypes: CliBodyMedia[]
  defaultMediaType: CliBodyMedia | undefined

  constructor({ names }: BodyMediaTypesArgs) {
    this.mediaTypes = names.flatMap((mediaType) => {
      const kind = new CliBodyMediaKind({ mediaType }).kind

      return kind === undefined ? [] : [{ mediaType, kind }]
    })
    this.defaultMediaType = this.mediaTypes.find(({ kind }) => kind === 'json') ?? this.mediaTypes[0]
  }
}

/** Arguments for {@link CliRequestBody}. */
type CliRequestBodyArgs = {
  operation: OasOperation
  /** Overrides by property name, from the `properties` enrichment. */
  overrides: Record<string, PropertyOverride>
}

/**
 * The request body of an operation, as the CLI takes it (spec R16 to R20).
 * The default media type decides what the CLI builds ({@link BodyContentChoice}).
 * Field options come from its schema when it is an object with properties,
 * without `readOnly` ones (R17). Pure.
 */
export class CliRequestBody {
  /** Whether the operation has a body at all. */
  present: boolean
  /** Whether the operation has a body the CLI can build. An operation without one is supported. */
  supported: boolean
  mediaTypes: CliBodyMedia[]
  defaultMediaType: CliBodyMedia | undefined
  required: boolean
  description: Maybe<string>
  fields: CliPropertyField[]
  /** The multipart form a raw body can also be sent as, with its parts as field options (spec R19a). */
  parts: CliRawParts | undefined
  /** The schema of the default media type, for the body check (spec R36). `undefined` for a raw body or none. */
  schema: OasSchema | OasRef<'schema'> | undefined

  constructor({ operation, overrides }: CliRequestBodyArgs) {
    const document = new BodyDocument({ operation })
    const media = new BodyMediaTypes({ names: document.mediaTypes })
    const content = new BodyContentChoice({
      requestBody: document.requestBody,
      media: media.defaultMediaType,
      mediaTypes: media.mediaTypes,
      parameterNames: new Set(operation.toParams(['path', 'query', 'header']).map(({ name }) => name)),
      overrides,
    }).content

    this.present = document.requestBody !== undefined
    this.mediaTypes = media.mediaTypes
    this.defaultMediaType = media.defaultMediaType
    this.supported = !this.present || this.mediaTypes.length > 0
    this.required = document.required
    this.description = document.description
    this.schema = content.schema
    this.fields = content.fields
    this.parts = content.parts
  }
}

/** How many objects deep a body property's field option can be, as in cf (`propertiesFromSchema`). */
const MAX_NESTING = 3

/** Characters a property name cannot have in a flag segment, as in cf: such a property is set with `--body`. */
const UNFLAGGABLE = /[/~.[\]{}()]/

/**
 * A multipart file part's name that cf makes a flag of (`fileFlagSegment`):
 * letters, digits, `.`, `_` and `-`. The `_` or `.` at its start goes, and each
 * `.` is a word break: `_worker.bundle` is `--worker-bundle` (spec R19).
 */
const FILE_PART_NAME = /^[_.]*[A-Za-z0-9][A-Za-z0-9._-]*$/

/** Whether a schema is a file: `format: binary`, or a list of them. */
const isFileSchema = (schema: OasSchema | OasRef<'schema'> | CustomValue | undefined): boolean =>
  match(schema?.resolve())
    .returnType<boolean>()
    .with({ type: 'string', format: { inner: 'binary' } }, () => true)
    .with(
      { type: 'array' },
      ({ items }) =>
        match(items.resolve()).returnType<boolean>().with({ type: 'string', format: { inner: 'binary' } }, () => true)
          .otherwise(
            () => false,
          ),
    )
    .otherwise(() => false)

/** Arguments for {@link CliPropertyFields}. */
type CliPropertyFieldsArgs = {
  /** The property's own name: `lat`. */
  name: string
  /** The property's path in the body, which ends with its name: `['location', 'lat']`. */
  path: string[]
  /** The flag words of the object the property is in, for a nested one. */
  prefix: CliWords | undefined
  /** The property's schema in each member that has it, the first one's first (spec R17a). */
  versions: PropertyVersion[]
  /** Whether the body requires the property: its object lists it, and every object above it is required too. */
  required: boolean
  /** Overrides by property path, joined with `.`: `location.lat` for a nested one. */
  overrides: Record<string, PropertyOverride>
  /** The wire names of the properties this one cannot be given with, in a union. */
  conflicts: string[]
  /** The wire names of the properties a union member with this one requires (cf's `implies`). */
  implies: string[]
  /** The merged enum values across a union's members, for a property of a member. */
  choices: Scalar[] | undefined
  /** By wire name: what the members of a union body give each option, from {@link CliLeafConstraints}. */
  constraints: Record<string, LeafConstraint>
  /**
   * Whether an object or a union with object members gets an option for each
   * property inside it. Not in a multipart body: as cf, it is one part, as JSON.
   */
  flatten: boolean
}

/** One version of an object property whose schema resolves to an object. */
type ObjectVersion = {
  version: PropertyVersion
  object: OasObject
}

/** The field options of a property, and each one's leaf: what the members of a union body read. */
type FieldsPart = {
  fields: CliPropertyField[]
  leaves: CliLeaf[]
}

/** Whether `wire` is one of `wires`, or inside one of them: a conflict with `location` covers `location.lat`. */
const isCovered = (wires: string[], wire: string): boolean =>
  wires.some((other) => wire === other || wire.startsWith(`${other}.`))

/** The parts of several properties, one after the other. */
const toFieldsPart = (parts: CliPropertyFields[]): FieldsPart => ({
  fields: parts.flatMap(({ fields }) => fields),
  leaves: parts.flatMap(({ leaves }) => leaves),
})

/** Arguments for {@link CliNestedWords}. */
type CliNestedWordsArgs = {
  /** The property's name. */
  name: string
  /** The flag words of the object the property is in, for a nested one. */
  prefix: CliWords | undefined
  override: PropertyOverride | undefined
  extensionFields: Readonly<Record<string, unknown>>
}

/**
 * The flag words of a property whose own properties are flattened: its rename
 * (the override, `x-forge-property-name` or `x-fern-property-name`), else its
 * wire name, after the words of the object it is in. The same rule as the
 * name of a field option ({@link CliFieldName}).
 */
class CliNestedWords {
  words: CliWords

  constructor({ name, prefix, override, extensionFields }: CliNestedWordsArgs) {
    this.words = new CliFieldName({
      wire: name,
      rename: new CliPropertyRename({ override, extensionFields }).name,
      prefix,
    }).words
  }
}

/** Arguments for {@link PropertyOptionSchema}. */
type PropertyOptionSchemaArgs = {
  /** The property's own name. */
  name: string
  /** Its schema, or `undefined` when no member has its whole path. */
  schema: OasSchema | OasRef<'schema'> | CustomValue | undefined
  override: PropertyOverride | undefined
  /** Whether it is a top-level part of a multipart body: a file part keeps its option, as cf names it (spec R19). */
  multipartPart: boolean
}

/**
 * The resolved schema of a body property that can have options, or
 * `undefined` when it has none and is set with `--body`: a `readOnly`
 * property (`isReadOnly()` reads it on a reference too, as Forge does), one
 * whose name cannot be a flag segment, and one the enrichment gives
 * `option: false` (spec R17e), with all inside it.
 */
class PropertyOptionSchema {
  schema: OasSchema | CustomValue | undefined

  constructor({ name, schema, override, multipartPart }: PropertyOptionSchemaArgs) {
    const fileName = multipartPart && isFileSchema(schema) && FILE_PART_NAME.test(name)
    const open = schema !== undefined && !schema.isReadOnly() && (fileName || !UNFLAGGABLE.test(name)) &&
      override?.option !== false

    this.schema = open ? schema.resolve() : undefined
  }
}

/** A property with no option: it is set with `--body`. */
class NoPropertyFields implements FieldsPart {
  fields: CliPropertyField[] = []
  leaves: CliLeaf[] = []
}

/** Arguments for {@link SinglePropertyField}. */
type SinglePropertyFieldArgs = CliPropertyFieldsArgs & {
  /** The property's schema, resolved. */
  schema: OasSchema
}

/**
 * A property that is one option: a scalar, or a map, an array, a union of
 * scalars or an object at the depth limit, which takes JSON (R11). Its
 * conflicts and implies are its top-level property's, then what the members
 * of a union body give it.
 */
class SinglePropertyField implements FieldsPart {
  fields: CliPropertyField[]
  leaves: CliLeaf[]

  constructor(
    { name, path, prefix, versions, required, overrides, conflicts, implies, choices, constraints, schema }:
      SinglePropertyFieldArgs,
  ) {
    const wire = path.join('.')
    const extra = constraints[wire] ?? { conflicts: [], implies: [] }

    this.fields = [
      new CliPropertyField({
        name,
        path,
        prefix,
        schema,
        required,
        override: overrides[wire],
        conflicts: [...conflicts, ...extra.conflicts.filter((other) => !isCovered(conflicts, other))],
        implies: [...implies, ...extra.implies.filter((other) => !implies.includes(other))],
        choices,
      }),
    ]
    this.leaves = [{ wire, path, required, versions }]
  }
}

/** Arguments for {@link ObjectPropertyFields}. */
type ObjectPropertyFieldsArgs = CliPropertyFieldsArgs & {
  /** The property's schema in the first member, resolved. */
  object: OasObject
}

/**
 * An object property (spec R17): flattened ({@link FlattenedObjectFields}),
 * or, with no properties, at the depth limit, or in a multipart body, one
 * option that takes JSON.
 *
 * In a union body, the property's schema can differ between members (spec
 * R17a). As cf's `deepMergeObjects` does, the versions that are objects give
 * their properties together: Cloudflare's `hyperdrive create` has an empty
 * `integration` in one member and one with 6 properties in the other, so it
 * gets 6 options.
 */
class ObjectPropertyFields implements FieldsPart {
  fields: CliPropertyField[]
  leaves: CliLeaf[]

  constructor({ object, ...args }: ObjectPropertyFieldsArgs) {
    const { path, versions, flatten } = args
    // A union property's child (R17b): the object of each of the union's members, together.
    const objects = versions.flatMap((version) =>
      version.alternatives.flatMap((schema) =>
        match(schema.resolve())
          .returnType<ObjectVersion[]>()
          .with({ type: 'object' }, (resolved) => [{ version, object: resolved }])
          .otherwise(() => [])
      )
    )
    const names = [...new Set(objects.flatMap(({ object: member }) => Object.keys(member.properties)))]
    const part = !flatten || names.length === 0 || path.length > MAX_NESTING
      ? new SinglePropertyField({ ...args, schema: object })
      : new FlattenedObjectFields({ ...args, object, objects, names })

    this.fields = part.fields
    this.leaves = part.leaves
  }
}

/** Arguments for {@link FlattenedObjectFields}. */
type FlattenedObjectFieldsArgs = ObjectPropertyFieldsArgs & {
  /** The object of each version, the first member's first. */
  objects: ObjectVersion[]
  /** The names of the properties of all of them together. */
  names: string[]
}

/**
 * An object property flattened, as cf does: each of its properties is a
 * field option named after both (`--location-lat`), down to
 * {@link MAX_NESTING} objects deep.
 */
class FlattenedObjectFields implements FieldsPart {
  fields: CliPropertyField[]
  leaves: CliLeaf[]

  constructor(
    { name, path, prefix, required, overrides, conflicts, implies, constraints, flatten, object, objects, names }:
      FlattenedObjectFieldsArgs,
  ) {
    const words = new CliNestedWords({
      name,
      prefix,
      override: overrides[path.join('.')],
      extensionFields: object.extensionFields,
    }).words
    const members = objects.map(({ object: member }) => new CliObjectMember({ schema: member }))
    const part = toFieldsPart(names.map((childName) =>
      new CliPropertyFields({
        name: childName,
        path: [...path, childName],
        prefix: words,
        versions: objects.flatMap(({ version, object: member }) =>
          Object.entries(member.properties).filter(([property]) => property === childName).map(([, child]) => ({
            member: version.member,
            schema: child,
            steps: [...version.steps, member.required.includes(childName)],
            alternatives: [child],
          }))
        ),
        required: required && objects.every(({ object: member }) => member.required.includes(childName)),
        overrides,
        conflicts,
        implies,
        // As at the top level: the enum values that each version gives the property, together.
        choices: new CliMergedChoices({ name: childName, members }).choices,
        constraints,
        flatten,
      })
    ))

    this.fields = part.fields
    this.leaves = part.leaves
  }
}

/** Arguments for {@link UnionPropertyFields}. */
type UnionPropertyFieldsArgs = CliPropertyFieldsArgs & {
  /** The property's schema in the first member, resolved. */
  union: OasUnion
}

/**
 * A union property (R17b): flattened when it has an object member
 * ({@link FlattenedUnionFields}), or, with none, at the depth limit, or in a
 * multipart body, one option that takes JSON. An `anyOf` is flattened as a
 * `oneOf` is; cf flattens a `oneOf` only.
 */
class UnionPropertyFields implements FieldsPart {
  fields: CliPropertyField[]
  leaves: CliLeaf[]

  constructor({ union, ...args }: UnionPropertyFieldsArgs) {
    const { path, flatten } = args
    const members = new CliUnionMembers({ union, depth: 0 }).members
    const objects = members.filter((member) =>
      match(member)
        .returnType<boolean>()
        .with({ type: 'object' }, ({ properties }) => !isEmpty(properties))
        .otherwise(() => false)
    )
    const part = !flatten || objects.length === 0 || path.length > MAX_NESTING
      ? new SinglePropertyField({ ...args, schema: union })
      : new FlattenedUnionFields({ ...args, union, members })

    this.fields = part.fields
    this.leaves = part.leaves
  }
}

/** Arguments for {@link FlattenedUnionFields}. */
type FlattenedUnionFieldsArgs = UnionPropertyFieldsArgs & {
  /** The union's members, nested unions flattened. */
  members: OasSchema[]
}

/**
 * A union property flattened as a union body is (R17b): the properties of
 * its object members are options named after the union (`--value-pool-id`).
 * A member that is not an object with properties gets no option.
 */
class FlattenedUnionFields implements FieldsPart {
  fields: CliPropertyField[]
  leaves: CliLeaf[]

  constructor(
    { name, path, prefix, versions, required, overrides, conflicts, constraints, flatten, union, members }:
      FlattenedUnionFieldsArgs,
  ) {
    const shape = new CliUnionProperties({ members: members.map((schema) => new CliObjectMember({ schema })) }).shape
    const words = new CliNestedWords({
      name,
      prefix,
      override: overrides[path.join('.')],
      extensionFields: union.extensionFields,
    }).words
    const toWires = (names: string[]): string[] => names.map((other) => [...path, other].join('.'))
    const withInner = mergeConstraints(
      constraints,
      new UnionInnerConstraints({ path, words, shape, overrides, flatten }).byWire,
    )
    const part = toFieldsPart(shape.properties.map((child) =>
      new CliPropertyFields({
        name: child.name,
        path: [...path, child.name],
        prefix: words,
        // This union's own members conflict and imply by `shape`. For the body's members, each option
        // inside it belongs to the members whose version is a union too: in `hyperdrive create` the
        // other member's `origin` is an empty object. It is required there when each of its members
        // requires it. The schema of each of this union's members goes with it, for an object child.
        versions: versions.filter((version) =>
          match(version.schema.resolve()).returnType<boolean>().with({ type: 'union' }, () => true).otherwise(() =>
            false
          )
        ).map((version) => ({
          member: version.member,
          schema: child.schema,
          steps: [...version.steps, child.required],
          alternatives: child.versions.map(({ schema }) => schema),
        })),
        required: required && child.required,
        overrides,
        conflicts: [...conflicts, ...toWires(child.conflicts)],
        implies: toWires(child.implies),
        choices: child.choices,
        constraints: withInner,
        flatten,
      })
    ))

    this.fields = part.fields
    this.leaves = part.leaves
  }
}

/** Arguments for {@link UnionInnerConstraints}. */
type UnionInnerConstraintsArgs = {
  path: string[]
  /** The union's flag words. */
  words: CliWords
  shape: BodyPropertiesShape
  overrides: Record<string, PropertyOverride>
  flatten: boolean
}

/**
 * As cf's oneOfConstraints, for a union property too: each option inside it,
 * at any depth, conflicts and needs by this union's own members
 * (`--host-hostname` needs `--host-resolver-network-tunnel-id`). A first
 * pass on the members' own versions finds the options and what each member
 * gives them. A member that is not an object with properties, as most of
 * Cloudflare's zone setting `value`s are, gets no option, as in cf: such a
 * value is set with `--body` only.
 */
class UnionInnerConstraints {
  byWire: Record<string, LeafConstraint>

  constructor({ path, words, shape, overrides, flatten }: UnionInnerConstraintsArgs) {
    this.byWire = new CliLeafConstraints({
      leaves: shape.properties.flatMap((child) =>
        new CliPropertyFields({
          name: child.name,
          path: [...path, child.name],
          prefix: words,
          versions: child.versions.map((version) => ({
            ...version,
            // The steps above the union are given: every member is inside them.
            steps: [...path.map(() => true), ...version.steps],
          })),
          // As cf's `requiredProperty`: required within the union, whether or not the body requires it.
          required: child.required,
          overrides,
          conflicts: [],
          implies: [],
          choices: child.choices,
          constraints: {},
          flatten,
        }).leaves
      ),
      distinct: shape.distinct,
      properties: shape.properties,
      depth: path.length,
    }).byWire
  }
}

/**
 * The field options of one body property (spec R17), by its kind: none
 * ({@link PropertyOptionSchema}, a custom value, or a property with no type,
 * which cf sets with `--body` too), one option, a flattened object, or a
 * flattened union.
 */
class CliPropertyFields implements FieldsPart {
  fields: CliPropertyField[]
  leaves: CliLeaf[]

  constructor(args: CliPropertyFieldsArgs) {
    const { name, path, versions, overrides, flatten } = args
    const option = new PropertyOptionSchema({
      name,
      schema: versions[0]?.schema,
      override: overrides[path.join('.')],
      multipartPart: !flatten && path.length === 1,
    }).schema
    const part = match(option)
      .returnType<FieldsPart>()
      // Under `system.anyOf: unknown`, an `anyOf` property is a property with no type.
      .with(P.union(undefined, { type: 'custom' }, { type: 'unknown' }), () => new NoPropertyFields())
      .with({ type: 'object' }, (object) => new ObjectPropertyFields({ ...args, object }))
      .with({ type: 'union' }, (union) => new UnionPropertyFields({ ...args, union }))
      .otherwise((schema) => new SinglePropertyField({ ...args, schema }))

    this.fields = part.fields
    this.leaves = part.leaves
  }
}
