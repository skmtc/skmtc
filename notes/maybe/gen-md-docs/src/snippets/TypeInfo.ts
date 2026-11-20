import {
  List,
  nothing,
  SnippetBase,
  type GenerateContextType,
  type Maybe,
  type Nothing,
  type OasSchema,
  type OasRef,
  type RefName
} from '@skmtc/core'
import { match, P } from 'ts-pattern'
import { Enums } from './Enums.ts'
import { Bound, Constraint, Constraints, UniqueItems } from './Constraints.ts'
import { InlineCode } from './InlineCode.ts'
import { UnresolvedMarker } from './Unresolved.ts'
import { ComponentName } from './ComponentName.ts'
import { toSiteSchema } from '../safeResolve.ts'

type TypeNameArgs = {
  context: GenerateContextType
  schema: OasSchema | OasRef<'schema'>
}

/**
 * The display type of a schema: a `$ref`'s {@link ComponentName}, linked to
 * its definition when it names one (`` [`SimpleUser`](#type-simple-user) ``);
 * `Item[]` for an array, from its items; otherwise the type, as in
 * `` `string` ``. The link lands on the definition in the same document: the
 * `DocumentSchema` the type is written in defines each type in
 * {@link TypeName.links} there.
 */
export class TypeName extends SnippetBase {
  name: string
  /** The anchor of the definition the type links to. */
  anchor: string | undefined
  /** The `$ref` the type ends in names nothing. */
  unresolved: boolean
  /** The component schemas the type links to: its `$ref`'s, when it names one. */
  links: RefName[]

  constructor({ context, schema }: TypeNameArgs) {
    super({ context, stackTrail: schema.stackTrail.clone() })

    if (schema.isRef()) {
      const refName = schema.toRefName()
      const component = new ComponentName({ context, refName })
      const resolves = toSiteSchema(schema).type !== 'dangling'

      this.name = component.name
      this.anchor = resolves ? component.anchor : undefined
      this.unresolved = !resolves
      this.links = resolves ? [refName] : []
    } else if (schema.type === 'array') {
      const items = new TypeName({ context, schema: schema.items })

      this.name = `${items.name}[]`
      this.anchor = items.anchor
      this.unresolved = items.unresolved
      this.links = items.links
    } else {
      this.name = schema.type
      this.anchor = undefined
      this.unresolved = false
      this.links = []
    }
  }

  override toString(): string {
    return this.anchor !== undefined ? `[\`${this.name}\`](#${this.anchor})` : `\`${this.name}\``
  }
}

type ModifiersArgs = {
  /** `nothing` for a type that has no format. */
  format: Maybe<string>
  nullable?: boolean
  required: boolean | undefined
  deprecated?: boolean
  readOnly?: boolean
  writeOnly?: boolean
}

/** A schema's format and flags, space-separated: `date-time nullable required read-only`. */
export class Modifiers extends List<string> {
  constructor({ format, nullable, required, deprecated, readOnly, writeOnly }: ModifiersArgs) {
    super(
      [
        format === '' ? nothing : format,
        nullable === true ? 'nullable' : nothing,
        required === true ? 'required' : nothing,
        deprecated === true ? 'deprecated' : nothing,
        readOnly === true ? 'read-only' : nothing,
        writeOnly === true ? 'write-only' : nothing
      ],
      ' '
    )
  }
}

type TypeFacetsArgs = {
  modifiers: Modifiers
  /** `nothing` for a type that has no allowed values: a union, an unknown. */
  enums: Enums | Nothing
  constraints: Constraints | Nothing
}

/**
 * What a type annotation shows after the type: its modifiers, its allowed
 * values ({@link Enums}) and its {@link Constraints}. The list leaves out each
 * one that is absent, and is absent itself when all three are.
 */
export class TypeFacets extends List<Modifiers | Enums | Constraints> {
  constructor({ modifiers, enums, constraints }: TypeFacetsArgs) {
    super([modifiers, enums, constraints], ' ')
  }
}

type ToTypeFacetsArgs = {
  context: GenerateContextType
  schema: OasSchema
  required: boolean | undefined
}

/**
 * The facets of a resolved schema, from its own type's fields: one dispatch on
 * the type, so each type reads only the fields it has.
 */
const toTypeFacets = ({ context, schema, required }: ToTypeFacetsArgs): TypeFacets =>
  match(schema)
    .with(
      { type: 'string' },
      string =>
        new TypeFacets({
          modifiers: new Modifiers({
            format: string.format,
            nullable: string.nullable,
            required,
            deprecated: string.deprecated,
            readOnly: string.readOnly,
            writeOnly: string.writeOnly
          }),
          enums: Enums.from({ context, enums: string.enums }),
          constraints: Constraints.from({
            context,
            items: [
              Constraint.from({ context, label: 'min length', value: string.minLength }),
              Constraint.from({ context, label: 'max length', value: string.maxLength }),
              Constraint.from({ context, label: 'pattern', value: InlineCode.from({ context, value: string.pattern }) })
            ],
            defaultValue: string.default
          })
        })
    )
    .with(
      { type: P.union('number', 'integer') },
      number =>
        new TypeFacets({
          modifiers: new Modifiers({
            format: number.format,
            nullable: number.nullable,
            required,
            deprecated: number.deprecated,
            readOnly: number.readOnly,
            writeOnly: number.writeOnly
          }),
          enums: Enums.from({ context, enums: number.enums }),
          constraints: Constraints.from({
            context,
            items: [
              Bound.from({ context, label: 'minimum', value: number.minimum, exclusive: number.exclusiveMinimum }),
              Bound.from({ context, label: 'maximum', value: number.maximum, exclusive: number.exclusiveMaximum }),
              Constraint.from({ context, label: 'multiple of', value: number.multipleOf })
            ],
            defaultValue: number.default
          })
        })
    )
    .with(
      { type: 'array' },
      array =>
        new TypeFacets({
          modifiers: new Modifiers({
            format: nothing,
            nullable: array.nullable,
            required,
            deprecated: array.deprecated,
            readOnly: array.readOnly,
            writeOnly: array.writeOnly
          }),
          enums: Enums.from({ context, enums: array.enums }),
          // Core keeps an array's default as `defaultValue`, which the docs do not show.
          constraints: Constraints.from({
            context,
            items: [
              Constraint.from({ context, label: 'min items', value: array.minItems }),
              Constraint.from({ context, label: 'max items', value: array.maxItems }),
              array.uniqueItems ? new UniqueItems({ context }) : nothing
            ],
            defaultValue: nothing
          })
        })
    )
    .with(
      { type: 'object' },
      object =>
        new TypeFacets({
          modifiers: new Modifiers({
            format: nothing,
            nullable: object.nullable,
            required,
            deprecated: object.deprecated,
            readOnly: object.readOnly,
            writeOnly: object.writeOnly
          }),
          enums: Enums.from({ context, enums: object.enums }),
          constraints: Constraints.from({
            context,
            items: [
              Constraint.from({ context, label: 'min properties', value: object.minProperties }),
              Constraint.from({ context, label: 'max properties', value: object.maxProperties })
            ],
            defaultValue: object.default
          })
        })
    )
    .with(
      { type: 'boolean' },
      boolean =>
        new TypeFacets({
          modifiers: new Modifiers({
            format: nothing,
            nullable: boolean.nullable,
            required,
            deprecated: boolean.deprecated,
            readOnly: boolean.readOnly,
            writeOnly: boolean.writeOnly
          }),
          enums: Enums.from({ context, enums: boolean.enums }),
          constraints: Constraints.from({ context, items: [], defaultValue: boolean.default })
        })
    )
    .with(
      { type: 'union' },
      union =>
        new TypeFacets({
          modifiers: new Modifiers({ format: nothing, nullable: union.nullable, required }),
          enums: nothing,
          constraints: Constraints.from({ context, items: [], defaultValue: union.default })
        })
    )
    .with(
      { type: 'unknown' },
      unknown =>
        new TypeFacets({
          modifiers: new Modifiers({ format: nothing, nullable: unknown.nullable, required }),
          enums: nothing,
          constraints: nothing
        })
    )
    .exhaustive()

type TypeInfoArgs = {
  context: GenerateContextType
  schema: OasSchema | OasRef<'schema'>
  /** What `schema` resolves to. */
  resolved: OasSchema
  required: boolean | undefined
}

/**
 * Renders a schema's type annotation — the Markdown counterpart of the docs
 * viewer's `TypeInfo`: the {@link TypeName}, then the {@link TypeFacets} an
 * agent needs to build a valid value, then the unresolved marker when the type
 * ends in a `$ref` that names nothing. Example:
 * `` `string` required (min length: 3, pattern: `^[a-z]+$`) ``.
 */
export class TypeInfo extends SnippetBase {
  annotation: List<TypeName | TypeFacets | UnresolvedMarker>
  /** The component schemas the annotation links to. */
  links: RefName[]

  constructor({ context, schema, resolved, required }: TypeInfoArgs) {
    super({ context, stackTrail: schema.stackTrail.clone() })

    const typeName = new TypeName({ context, schema })

    this.links = typeName.links

    this.annotation = new List(
      [
        typeName,
        toTypeFacets({ context, schema: resolved, required }),
        typeName.unresolved ? new UnresolvedMarker({ context }) : nothing
      ],
      ' '
    )
  }

  override toString(): string {
    return `${this.annotation}`
  }
}

type UnresolvedTypeInfoArgs = {
  context: GenerateContextType
  /** A `$ref` that names nothing. */
  schema: OasSchema | OasRef<'schema'>
  required: boolean | undefined
}

/**
 * The type annotation of a `$ref` that names nothing: its name, `required`
 * when it is, and the unresolved marker. With no schema behind it, it has no
 * facets or link to show. Example: `` `Missing` required (unresolved $ref) ``.
 */
export class UnresolvedTypeInfo extends SnippetBase {
  annotation: List<TypeName | string | UnresolvedMarker>
  /** The component schemas the annotation links to: none, as its `$ref` names nothing. */
  links: RefName[]

  constructor({ context, schema, required }: UnresolvedTypeInfoArgs) {
    super({ context, stackTrail: schema.stackTrail.clone() })

    const typeName = new TypeName({ context, schema })

    this.links = typeName.links
    this.annotation = new List(
      [typeName, required === true ? 'required' : nothing, new UnresolvedMarker({ context })],
      ' '
    )
  }

  override toString(): string {
    return `${this.annotation}`
  }
}

type AliasTypeInfoArgs = {
  context: GenerateContextType
  /** A `$ref` to a component that is itself a `$ref`. */
  schema: OasRef<'schema'> | OasSchema
  required: boolean | undefined
}

/**
 * The type annotation of a `$ref` to an alias (a component that is itself a
 * `$ref`): the link to the alias's definition, and `required` when it is. The
 * facets are those of what the alias names, shown in the alias's definition.
 * Example: `` [`AccountId`](#type-account_id) required ``.
 */
export class AliasTypeInfo extends SnippetBase {
  annotation: List<TypeName | string>
  /** The component schemas the annotation links to: the alias. */
  links: RefName[]

  constructor({ context, schema, required }: AliasTypeInfoArgs) {
    super({ context, stackTrail: schema.stackTrail.clone() })

    const typeName = new TypeName({ context, schema })

    this.links = typeName.links
    this.annotation = new List([typeName, required === true ? 'required' : nothing], ' ')
  }

  override toString(): string {
    return `${this.annotation}`
  }
}
