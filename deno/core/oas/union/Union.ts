import { emptyRecord } from '@/helpers/empty.ts'
import { type JsonValue, isJsonValue } from '@/types/JsonValue.ts'
import { Maybe, Nothing, nothing } from '@/dsl/Nothing.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { removeLimitedExamples, toSiteExamples, toSiblingAnnotations, toSiblingValue } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasDiscriminator } from '../discriminator/Discriminator.ts'
import type { OasExternalDocs } from '../externalDocs/ExternalDocs.ts'
import type { OasSchema } from '../schema/Schema.ts'
import type { OasRef } from '../ref/Ref.ts'
import { OasBase } from '@/types/OasBase.ts'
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
  externalDocs?: OasExternalDocs | undefined
  /** Whether the union value can be null */
  nullable?: boolean
  /** Discriminator object for creating tagged unions */
  discriminator?: OasDiscriminator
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
 * import { OasUnion, OasString, OasInteger, Present } from '@skmtc/core';
 *
 * const stringOrNumber = new OasUnion({
 *   ...OasUnion.filler,
 *   title: new Present('StringOrNumber'),
 *   description: new Present('A value that can be either a string or number'),
 *   members: [
 *     new OasString({ ...OasString.filler, title: new Present('String Value') }),
 *     new OasInteger({ ...OasInteger.filler, title: new Present('Integer Value') })
 *   ]
 * });
 *
 * // This represents: string | number
 * ```
 *
 * @example Discriminated union (tagged union)
 * ```typescript
 * const shape = new OasUnion({
 *   ...OasUnion.filler,
 *   title: new Present('Shape'),
 *   description: new Present('Different types of geometric shapes'),
 *   discriminator: new OasDiscriminator({
 *     propertyName: 'type',
 *     mapping: {
 *       'circle': '#/components/schemas/Circle',
 *       'square': '#/components/schemas/Square'
 *     }
 *   }),
 *   members: [
 *     new OasRef({ $ref: '#/components/schemas/Circle' }),
 *     new OasRef({ $ref: '#/components/schemas/Square' })
 *   ]
 * });
 *
 * // This creates a tagged union that can be narrowed by the 'type' property
 * ```
 *
 * @example Nullable union
 * ```typescript
 * const nullableStatus = new OasUnion({
 *   ...OasUnion.filler,
 *   title: new Present('NullableStatus'),
 *   nullable: true,
 *   members: [
 *     new OasString({ ...OasString.filler, enum: ['active', 'inactive'] }),
 *     new OasString({ ...OasString.filler, enum: ['pending', 'suspended'] })
 *   ],
 *   default: new Present(null)
 * });
 *
 * // This represents: ('active' | 'inactive' | 'pending' | 'suspended') | null
 * ```
 *
 * @example Complex nested union
 * ```typescript
 * const apiResponse = new OasUnion({
 *   ...OasUnion.filler,
 *   title: new Present('ApiResponse'),
 *   description: new Present('Response from API endpoint'),
 *   members: [
 *     new OasObject({
 *       ...OasObject.filler,
 *       title: new Present('SuccessResponse'),
 *       properties: {
 *         success: new OasBoolean({ ...OasBoolean.filler, default: new Present(true) }),
 *         data: new OasObject({ ...OasObject.filler, additionalProperties: true })
 *       }
 *     }),
 *     new OasObject({
 *       ...OasObject.filler,
 *       title: new Present('ErrorResponse'),
 *       properties: {
 *         error: new OasString(OasString.filler),
 *         code: new OasInteger(OasInteger.filler)
 *       }
 *     })
 *   ]
 * });
 *
 * // This represents: { success: boolean; data: Record<string, any> } | { error: string; code: number }
 * ```
 *
 * @example Using with references
 * ```typescript
 * const userOrAdmin = new OasUnion({
 *   ...OasUnion.filler,
 *   title: new Present('UserOrAdmin'),
 *   description: new Present('Either a regular user or an admin user'),
 *   members: [
 *     new OasRef({ $ref: '#/components/schemas/User' }),
 *     new OasRef({ $ref: '#/components/schemas/Admin' })
 *   ]
 * });
 *
 * // References will be resolved during processing
 * // This represents: User | Admin
 * ```
 */
export class OasUnion extends OasBase {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<
    Record<
      | 'title'
      | 'description'
      | 'example'
      | 'examples'
      | 'default',
      Nothing
    >
  > = Object.freeze({
    title: nothing,
    description: nothing,
    example: nothing,
    examples: nothing,
    default: nothing
  })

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
  externalDocs: OasExternalDocs | undefined
  /**
   * Indicates whether value can be null.
   */
  nullable: boolean | undefined
  /**
   * Discriminator object used to tag member types and make the union a tagged union.
   */
  discriminator: OasDiscriminator | undefined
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
   * not read what. `undefined` otherwise.
   */
  not: OasUnknown | undefined = undefined

  constructor(fields: UnionFields, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.externalDocs = fields.externalDocs
    this.nullable = fields.nullable
    this.discriminator = fields.discriminator
    this.members = fields.members
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.default = fields.default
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
    const nullable = this.nullable || ref?.nullable || undefined
    // The `example` and `examples` of `ref` that this schema takes. With these, the copy has none from this schema.
    const site = toSiteExamples({ siblings: ref, check: isJsonValue, nullable: undefined })
    const copy = new OasUnion({
      ...toSiblingAnnotations(this, ref),
      example: site?.example ?? this.example,
      examples: site?.examples ?? this.examples,
      externalDocs: this.externalDocs,
      nullable,
      discriminator: this.discriminator,
      members: this.members,
      default: Maybe.fromUndefined(toSiblingValue(ref?.default, isJsonValue)).or(this.default),
    })
    copy.stackTrail = this.stackTrail
    copy.not = this.not

    if (site === undefined) {
      // Keywords of `ref` that limit the values make a new schema, which the examples of this one do not describe.
      removeLimitedExamples({ copy, target: this, siblings: ref })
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
    const key = this.discriminator?.propertyName

    if (key === undefined) {
      return false
    }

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
