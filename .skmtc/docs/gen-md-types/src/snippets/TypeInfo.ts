import { SnippetBase } from '@skmtc/core/SnippetBase'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { OasSchema } from '@skmtc/core/OasSchema'
import type { OasRef } from '@skmtc/core/OasRef'
import type { RefParts } from '@skmtc/core/refFns'
import { Group } from '@skmtc/core/Group'
import { List } from '@skmtc/core/List'
import { type Maybe, nothing } from '@skmtc/core/Nothing'
import {
  ArrayConstraints,
  type ConstraintItem,
  Constraints,
  NumberConstraints,
  ObjectConstraints,
  StringConstraints
} from './Constraints.ts'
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
  links: RefParts[]

  constructor({ context, schema }: TypeNameArgs) {
    super({ context, stackTrail: schema.stackTrail.clone() })

    if (schema.isRef()) {
      const component = new ComponentName({ context, ref: schema })
      const resolves = toSiteSchema(schema).type !== 'dangling'

      this.name = component.name
      this.anchor = resolves ? component.anchor : undefined
      this.unresolved = !resolves
      this.links = resolves ? [schema] : []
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
  format?: Maybe<string>
  nullable?: boolean
  required: boolean | undefined
  deprecated?: boolean
  readOnly?: boolean
  writeOnly?: boolean
}

/** A schema's format and flags, space-separated: `date-time nullable required read-only`. */
export class Modifiers extends List<string> {
  constructor({ format = nothing, nullable, required, deprecated, readOnly, writeOnly }: ModifiersArgs) {
    super(
      [
        format.map(text => (text === '' ? nothing : text)),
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
  context: GenerateContextType
  modifiers: Modifiers
  /** `nothing` for a type that has no allowed values: a union, an intersection, an unknown. */
  enums: Maybe<readonly unknown[]>
  constraints: Constraints
}

/**
 * What a type annotation shows after the type: its modifiers, its allowed
 * values as inline code (``(`active`, `inactive`)``) and its
 * {@link Constraints} (`(min length: 3)`), each only when it has any.
 */
export class TypeFacets extends List<Modifiers | Group<InlineCode> | Group<ConstraintItem>> {
  constructor({ context, modifiers, enums, constraints }: TypeFacetsArgs) {
    super(
      [
        modifiers,
        Group.from(List.from(enums, value => new InlineCode({ context, value: String(value) })), '(', ')'),
        Group.from(constraints, '(', ')')
      ],
      ' '
    )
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
const toTypeFacets = ({ context, schema, required }: ToTypeFacetsArgs): TypeFacets => {
  switch (schema.type) {
    case 'string':
      return new TypeFacets({
        context,
        modifiers: new Modifiers({
          format: schema.format,
          nullable: schema.nullable,
          required,
          deprecated: schema.deprecated,
          readOnly: schema.readOnly,
          writeOnly: schema.writeOnly
        }),
        enums: schema.enums,
        constraints: new StringConstraints({ context, schema })
      })
    case 'number':
    case 'integer':
      return new TypeFacets({
        context,
        modifiers: new Modifiers({
          format: schema.format,
          nullable: schema.nullable,
          required,
          deprecated: schema.deprecated,
          readOnly: schema.readOnly,
          writeOnly: schema.writeOnly
        }),
        enums: schema.enums,
        constraints: new NumberConstraints({ context, schema })
      })
    case 'array':
      return new TypeFacets({
        context,
        modifiers: new Modifiers({
          nullable: schema.nullable,
          required,
          deprecated: schema.deprecated,
          readOnly: schema.readOnly,
          writeOnly: schema.writeOnly
        }),
        enums: schema.enums,
        constraints: new ArrayConstraints({ context, schema })
      })
    case 'object':
      return new TypeFacets({
        context,
        modifiers: new Modifiers({
          nullable: schema.nullable,
          required,
          deprecated: schema.deprecated,
          readOnly: schema.readOnly,
          writeOnly: schema.writeOnly
        }),
        enums: schema.enums,
        constraints: new ObjectConstraints({ context, schema })
      })
    case 'boolean':
      return new TypeFacets({
        context,
        modifiers: new Modifiers({
          nullable: schema.nullable,
          required,
          deprecated: schema.deprecated,
          readOnly: schema.readOnly,
          writeOnly: schema.writeOnly
        }),
        enums: schema.enums,
        constraints: new Constraints({ context, values: [], defaultValue: schema.default })
      })
    case 'union':
    case 'intersection':
      return new TypeFacets({
        context,
        modifiers: new Modifiers({ nullable: schema.nullable, required }),
        enums: nothing,
        constraints: new Constraints({ context, values: [], defaultValue: schema.default })
      })
    case 'unknown':
      return new TypeFacets({
        context,
        modifiers: new Modifiers({ nullable: schema.nullable, required }),
        enums: nothing,
        constraints: new Constraints({ context, values: [], defaultValue: nothing })
      })
    default: {
      const _exhaustive: never = schema
      throw new Error(`Unhandled schema type: ${Reflect.get(_exhaustive, 'type')}`)
    }
  }
}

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
  links: RefParts[]

  constructor({ context, schema, resolved, required }: TypeInfoArgs) {
    super({ context, stackTrail: schema.stackTrail.clone() })

    const typeName = new TypeName({ context, schema })
    const facets = toTypeFacets({ context, schema: resolved, required })

    this.links = typeName.links

    this.annotation = new List([typeName, facets, typeName.unresolved ? new UnresolvedMarker({ context }) : nothing], ' ')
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
  links: RefParts[]

  constructor({ context, schema, required }: UnresolvedTypeInfoArgs) {
    super({ context, stackTrail: schema.stackTrail.clone() })

    const typeName = new TypeName({ context, schema })

    this.links = typeName.links
    this.annotation = new List([typeName, required === true ? 'required' : nothing, new UnresolvedMarker({ context })], ' ')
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
  links: RefParts[]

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
