import { emptyRecord } from '@/helpers/empty.ts'
import { type JsonValue, isJsonValue } from '@/types/JsonValue.ts'
import { type Maybe, Nothing, nothing } from '@/dsl/Nothing.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { removeLimitedExamples, toSiteExamples, toSiblingAnnotations, toSiblingValue, toSiblings } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasDiscriminator } from '../discriminator/Discriminator.ts'
import type { OasExternalDocs } from '../externalDocs/ExternalDocs.ts'
import type { OasSchema } from '../schema/Schema.ts'
import type { OasRef } from '../ref/Ref.ts'
import { OasBase } from '@/types/OasBase.ts'
import { leftOutFlags, type LeftOutFlags, toLeftOutFlags, toWrittenFields } from '@/oas/writtenFlags.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { CustomValue } from '@/dsl/CustomValue.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'

/**
 * Constructor fields for {@link OasUnion}.
 */
export type UnionFields = {
  /** A short summary of the union type */
  title: Maybe<string>
  /** A description of the union type */
  description: Maybe<string>
  /** External documentation for the union type */
  externalDocs: Maybe<OasExternalDocs>
  /** Whether the union value can be null */
  nullable?: boolean
  /** Discriminator object for creating tagged unions */
  discriminator: Maybe<OasDiscriminator>
  /** Example value for the union */
  example: Maybe<JsonValue>
  /** Every entry of the schema's `examples` array, in document order. Left out, it is `nothing`. */
  examples?: Maybe<JsonValue[]>
  /** Default value for the union */
  default: Maybe<JsonValue>
  /** Array of schemas that make up the union members */
  members: (OasFlatSchema | OasRef<'schema'>)[]
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents a union type schema in the OpenAPI Specification.
 *
 * `OasUnion` handles both OpenAPI `oneOf` and `anyOf` constructs by mapping them
 * to TypeScript union types. While OpenAPI distinguishes between these concepts,
 * in TypeScript they both represent union types (A | B | C), making the distinction
 * less meaningful for code generation.
 *
 * This class supports both simple unions and discriminated (tagged) unions through
 * the discriminator property, which enables more precise type narrowing in generated code.
 *
 * ## Key Features
 *
 * - **Union Types**: Represents multiple possible schema types as a single union
 * - **Tagged Unions**: Supports discriminator properties for type narrowing
 * - **Reference Resolution**: Handles references to other schemas within union members
 * - **Nullable Support**: Can represent nullable union types (A | B | null)
 * - **JSON Schema**: Converts to standard JSON Schema format for validation
 *
 * @example Basic union type
 * ```typescript
 * import { OasUnion, OasString, OasInteger, Present, nothing } from '@skmtc/core';
 *
 * const stringOrNumber = new OasUnion({
 *   externalDocs: nothing,
 *   title: new Present('StringOrNumber'),
 *   description: new Present('A value that can be either a string or number'),
 *   example: nothing,
 *   default: nothing,
 *   discriminator: nothing,
 *   members: [
 *     new OasString({
 *       title: new Present('String Value'),
 *       description: nothing,
 *       format: nothing,
 *       default: nothing,
 *       pattern: nothing,
 *       enums: nothing,
 *       maxLength: nothing,
 *       minLength: nothing,
 *       example: nothing
 *     }),
 *     new OasInteger({
 *       title: new Present('Integer Value'),
 *       description: nothing,
 *       format: nothing,
 *       default: nothing,
 *       enums: nothing,
 *       example: nothing,
 *       multipleOf: nothing,
 *       maximum: nothing,
 *       minimum: nothing
 *     })
 *   ]
 * });
 *
 * // This represents: string | number
 * ```
 *
 * @example Discriminated union (tagged union)
 * ```typescript
 * import { OasDiscriminator, OasUnion, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // `$ref`s to `#/components/schemas/Circle` and `#/components/schemas/Square`
 * declare const circleRef: OasRef<'schema'>
 * declare const squareRef: OasRef<'schema'>
 *
 * const shape = new OasUnion({
 *   externalDocs: nothing,
 *   title: new Present('Shape'),
 *   description: new Present('Different types of geometric shapes'),
 *   example: nothing,
 *   default: nothing,
 *   discriminator: new Present(
 *     new OasDiscriminator({
 *       defaultMapping: nothing,
 *       propertyName: 'type',
 *       mapping: {
 *         'circle': '#/components/schemas/Circle',
 *         'square': '#/components/schemas/Square'
 *       }
 *     })
 *   ),
 *   members: [circleRef, squareRef]
 * });
 *
 * // This creates a tagged union that can be narrowed by the 'type' property
 * ```
 *
 * @example Nullable union
 * ```typescript
 * import { OasString, OasUnion, Present, nothing } from '@skmtc/core';
 *
 * const toStatus = (values: string[]) =>
 *   new OasString({
 *     title: nothing,
 *     description: nothing,
 *     format: nothing,
 *     default: nothing,
 *     pattern: nothing,
 *     enums: new Present(values),
 *     maxLength: nothing,
 *     minLength: nothing,
 *     example: nothing
 *   })
 *
 * const nullableStatus = new OasUnion({
 *   externalDocs: nothing,
 *   title: new Present('NullableStatus'),
 *   description: nothing,
 *   example: nothing,
 *   nullable: true,
 *   discriminator: nothing,
 *   members: [toStatus(['active', 'inactive']), toStatus(['pending', 'suspended'])],
 *   default: new Present(null)
 * });
 *
 * // This represents: ('active' | 'inactive' | 'pending' | 'suspended') | null
 * ```
 *
 * @example Using with references
 * ```typescript
 * import { OasUnion, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // The parser makes an object member a component schema, and the union
 * // has a `$ref` to it: here `User` and `Admin`.
 * declare const userRef: OasRef<'schema'>
 * declare const adminRef: OasRef<'schema'>
 *
 * const userOrAdmin = new OasUnion({
 *   externalDocs: nothing,
 *   title: new Present('UserOrAdmin'),
 *   description: new Present('Either a regular user or an admin user'),
 *   example: nothing,
 *   default: nothing,
 *   discriminator: nothing,
 *   members: [userRef, adminRef]
 * });
 *
 * // This represents: User | Admin
 * ```
 */
export class OasUnion extends OasBase {
  /**
   * Object is part the 'schema' set which is used
   * to define data types in an OpenAPI document.
   */
  oasType = 'schema' as const
  /**
   * Constant value 'union' useful for type narrowing and tagged unions.
   */
  type = 'union' as const
  /**
   * A short summary of the union.
   */
  title: Maybe<string>
  /**
   * A description of the union.
   */
  description: Maybe<string>
  /**
   * External documentation for the union.
   */
  externalDocs: Maybe<OasExternalDocs>
  /**
   * Indicates whether value can be null.
   */
  nullable: boolean
  /**
   * Discriminator object used to tag member types and make the union a tagged union.
   * `nothing` when the union has none.
   */
  discriminator: Maybe<OasDiscriminator>
  /**
   * Array of schemas or references to schemas that are part of the union.
   */
  members: (OasFlatSchema | OasRef<'schema'>)[]

  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>
  /**
   * An example of the union type.
   */
  example: Maybe<JsonValue>
  /**
   * Every entry of the schema's `examples` array (OpenAPI 3.1 and 3.2), in
   * document order. `nothing` when the schema has none. When the schema has no
   * `example`, `example` holds the first entry.
   */
  examples: Maybe<JsonValue[]>
  /**
   * The default value of the union type.
   */
  default: Maybe<JsonValue>

  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `nothing` otherwise.
   */
  not: Maybe<OasUnknown> = nothing

  /** The flags that were left out, for `toJSON`: see {@link toWrittenFlag}. */
  readonly [leftOutFlags]: LeftOutFlags

  constructor(fields: UnionFields, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.externalDocs = fields.externalDocs
    this.nullable = fields.nullable ?? false
    this.discriminator = fields.discriminator
    this.members = fields.members
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.default = fields.default
    this[leftOutFlags] = toLeftOutFlags(fields, ['nullable'])
  }

  isRef(): this is OasRef<'schema'> {
    return false
  }

  /** Always `false`: this schema has no `readOnly`. */
  isReadOnly(): boolean {
    return false
  }

  /** Always `false`: this schema has no `writeOnly`. */
  isWriteOnly(): boolean {
    return false
  }

  /**
   * A copy of this schema with what `ref` adds at its site applied: its
   * `nullable` and the keywords next to it (`SiblingKeywords`) that
   * this type takes, a sibling's value winning. A value that does not fit
   * this type is left out (the parser reports it). For `OasRef.resolve()`.
   * This schema does not change, and the copy shares its child schemas.
   */
  clone(ref?: OasRef<'schema'>): OasUnion {
    const siblings = toSiblings(ref?.siblings)
    const nullable = this.nullable || siblings.nullable || undefined
    // The `example` and `examples` of `ref` that this schema takes. With these, the copy has none from this schema.
    const site = toSiteExamples({ siblings, check: isJsonValue, nullable: undefined })
    const { example, examples } = site.valueOr(this)
    const copy = new OasUnion({
      ...toSiblingAnnotations(this, siblings),
      example,
      examples,
      externalDocs: this.externalDocs,
      nullable,
      discriminator: this.discriminator,
      members: this.members,
      default: toSiblingValue(siblings.default, isJsonValue).or(this.default),
    })
    copy.stackTrail = this.stackTrail
    copy.not = this.not

    if (site.isNothing()) {
      // Keywords of `ref` that limit the values make a new schema, which the examples of this one do not describe.
      removeLimitedExamples({ copy, target: this, siblings })
    }

    return copy
  }

  traverse(path: SchemaPath): OasSchema | OasRef<'schema'> {
    return traverseSchema(this, path)
  }

  resolve(): OasUnion {
    return this
  }

  resolveOnce(): OasUnion {
    return this
  }

  /**
   * Whether the discriminator alone picks the member of a value: the union
   * names a discriminator, and each member, followed through references, is
   * an object that is not nullable, that requires the discriminator's
   * property, and that allows only string literals for it. No value may
   * belong to two members. A member that is a union, or anything other than
   * an object, makes it `false`, as does a reference on the way that names
   * nothing in the document (kept when `parse.danglingRefs` lists `schema`).
   *
   * It reads the schemas only. A generator may refuse more: one that leaves
   * out `readOnly` properties cannot discriminate on one.
   */
  isDiscriminable(): boolean {
    if (Nothing.is(this.discriminator)) {
      return false
    }

    const key = this.discriminator.inner.propertyName
    const seen = new Set<string>()

    try {
      return this.members.every(member => {
        const values = toDiscriminatorValues(member, key)

        return (
          values !== undefined &&
          values.every(value => {
            if (seen.has(value)) {
              return false
            }

            seen.add(value)

            return true
          })
        )
      })
    } catch (error) {
      // A dangling reference: the schema it stands for is not known.
      if (DanglingRefError.is(error)) {
        return false
      }

      throw error
    }
  }

  /** The fields for `JSON.stringify`. A flag that was left out is not written. */
  toJSON(): object {
    return toWrittenFields(this)
  }
}

/**
 * The values a member allows for the discriminator `key`, or `undefined`
 * when the member is not an object, is nullable, or does not require `key`
 * with string literals only.
 */
const toDiscriminatorValues = (member: OasSchema | OasRef<'schema'>, key: string): string[] | undefined => {
  // `resolve()`, not `resolveOnce()`: the schema at this site, with the
  // keywords next to the reference (`properties`, `required`) applied.
  if (member.isRef()) {
    return member.nullable ? undefined : toDiscriminatorValues(member.resolve(), key)
  }

  if (member.type !== 'object' || member.nullable) {
    return undefined
  }

  const property = member.properties[key]

  return property === undefined || !member.required.includes(key) ? undefined : toLiteralValues(property)
}

/** The string literals a schema allows, or `undefined` when it allows anything else too. */
const toLiteralValues = (schema: OasSchema | OasRef<'schema'> | CustomValue): string[] | undefined => {
  if (schema.isRef()) {
    return schema.nullable ? undefined : toLiteralValues(schema.resolve())
  }

  if (schema.type !== 'string' || schema.nullable || Nothing.is(schema.enums)) {
    return undefined
  }

  const enums: (string | null)[] = schema.enums.inner
  const strings = enums.filter((value): value is string => value !== null)

  return strings.length > 0 && strings.length === enums.length ? strings : undefined
}
