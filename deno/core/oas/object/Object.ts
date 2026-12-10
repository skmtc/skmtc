import { emptyArray, emptyRecord } from '@/helpers/empty.ts'
import { nothing, Maybe } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, toSiblingEnums, toSiblingValue, isObjectValue } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasExternalDocs } from '../externalDocs/ExternalDocs.ts'
import type { OasSchema } from '../schema/Schema.ts'
import type { CustomValue } from '../../dsl/CustomValue.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasObject}.
 *
 * @template Nullable - Whether the object can be null (affects type unions)
 */
export type OasObjectFields<Nullable extends boolean | undefined> = {
  /** A short summary of the object */
  title: Maybe<string>
  /** A description of the object */
  description: Maybe<string>
  /** External documentation for the object */
  externalDocs?: OasExternalDocs | undefined
  /** Record mapping property names to their schemas */
  properties?: Readonly<Record<string, OasFlatSchema | OasRef<'schema'> | CustomValue>> | undefined
  /** Array of required property names */
  required?: readonly string[] | undefined
  /** Default value for the object (null allowed if Nullable is true) */
  default: Maybe<Nullable extends true ? Record<string, unknown> | null : Record<string, unknown>>
  /** Whether additional properties are allowed (true/false/schema) */
  additionalProperties?: boolean | OasFlatSchema | OasRef<'schema'> | undefined
  /** Whether the object value can be null */
  nullable?: Nullable
  /** Maximum number of properties allowed */
  maxProperties: Maybe<number>
  /** Minimum number of properties required */
  minProperties: Maybe<number>
  /** Array of valid enum values for the object */
  enums: Maybe<Nullable extends true ? (Record<string, unknown> | null)[] : Record<string, unknown>[]>
  /** The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2). Left out, it is `nothing`. */
  const?: Maybe<Nullable extends true ? Record<string, unknown> | null : Record<string, unknown>>
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Example value for the object (null allowed if Nullable is true) */
  example: Maybe<Nullable extends true ? Record<string, unknown> | null : Record<string, unknown>>
  /** Every entry of the schema's `examples` array, in document order. Left out, it is `nothing`. */
  examples?: Maybe<JsonValue[]>
  /** Whether the object is read-only */
  readOnly?: boolean
  /** Whether the object is write-only */
  writeOnly?: boolean
  /** Whether the object is deprecated */
  deprecated?: boolean
}

/**
 * Arguments for the {@link OasObject.addProperty} method.
 */
export type AddPropertyArgs = {
  /** The name of the property to add */
  name: string
  /** The schema definition for the property */
  schema: OasFlatSchema | OasRef<'schema'> | CustomValue | undefined
  /** Whether the property should be required */
  required?: boolean
}

/**
 * Represents an object schema in the OpenAPI Specification.
 *
 * `OasObject` handles both:
 * - **Objects**: Types with fixed, named properties (like TypeScript interfaces)
 * - **Records**: Types with dynamic keys and consistent value types (like TypeScript Record<string, T>)
 *
 * This class provides comprehensive support for object validation constraints,
 * property management, and JSON Schema conversion. It supports nullable types
 * through generic type parameters and handles complex property relationships.
 *
 * ## Key Features
 *
 * - **Property Management**: Add/remove properties with automatic required field handling
 * - **Type Safety**: Generic nullable type support with proper TypeScript inference
 * - **Validation**: Min/max properties, additional properties, and enum constraints
 * - **JSON Schema**: Convert to standard JSON Schema format for validation
 * - **Immutability**: All mutations return new instances (functional style)
 *
 * @template Nullable - Whether the object value itself can be null
 *
 * @example Basic object schema
 * ```typescript
 * import { OasObject, Present } from '@skmtc/core';
 *
 * const userObject = new OasObject({
 *   ...OasObject.filler,
 *   title: new Present('User'),
 *   description: new Present('A user in the system'),
 *   properties: {
 *     id: new OasString({ ...OasString.filler, title: new Present('User ID') }),
 *     name: new OasString({ ...OasString.filler, title: new Present('Full Name') }),
 *     email: new OasString({ ...OasString.filler, format: new Present('email') })
 *   },
 *   required: ['id', 'name'],
 *   additionalProperties: false
 * });
 * ```
 *
 * @example Dynamic property management
 * ```typescript
 * // Start with empty object
 * let schema = OasObject.empty();
 *
 * // Add properties dynamically
 * schema = schema.addProperty({
 *   name: 'id',
 *   schema: new OasString(OasString.filler),
 *   required: true
 * });
 *
 * schema = schema.addProperty({
 *   name: 'metadata',
 *   schema: new OasObject({ ...OasObject.filler, additionalProperties: true }),
 *   required: false
 * });
 *
 * // Remove a property
 * schema = schema.removeProperty('metadata');
 * ```
 *
 * @example Record-style object (additional properties)
 * ```typescript
 * const recordObject = new OasObject({
 *   ...OasObject.filler,
 *   title: new Present('StringMap'),
 *   description: new Present('A map of string keys to string values'),
 *   additionalProperties: new OasString(OasString.filler), // Any string key -> string value
 *   minProperties: new Present(1) // At least one property required
 * });
 *
 * // This allows: { [key: string]: string }
 * ```
 *
 * @example Nullable object support
 * ```typescript
 * const nullableUser = new OasObject<true>({
 *   ...OasObject.filler,
 *   nullable: true,
 *   properties: {
 *     name: new OasString(OasString.filler)
 *   },
 *   default: new Present(null) // Can have null default when nullable
 * });
 *
 * // This represents: { name: string } | null
 * ```
 */
export class OasObject<Nullable extends boolean | undefined = boolean | undefined> extends OasBase {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler = Object.freeze({
    title: nothing,
    description: nothing,
    default: nothing,
    maxProperties: nothing,
    minProperties: nothing,
    const: nothing,
    enums: nothing,
    example: nothing,
    examples: nothing
  })

  /**
   * Object is part the 'schema' set which is used
   * to define data types in an OpenAPI document.
   */
  oasType = 'schema' as const
  /**
   * Constant value 'object' useful for type narrowing and tagged unions.
   */
  type = 'object' as const
  /**
   * A short summary of the object.
   */
  title: Maybe<string>
  /**
   * A description of the object.
   */
  description: Maybe<string>
  /**
   * External documentation for the object.
   */
  externalDocs: OasExternalDocs | undefined
  /**
   * Indicates whether value can be null.
   */
  nullable: Nullable | undefined
  /**
   * A record which maps property names of the object to their schemas.
   */
  properties: Readonly<Record<string, OasFlatSchema | OasRef<'schema'> | CustomValue>>
  /**
   * An array of required property names.
   */
  required: readonly string[]
  /**
   * Indicates whether additional properties are allowed.
   *
   * This is equivalent to a Record type in TypeScript.
   */
  additionalProperties: boolean | OasFlatSchema | OasRef<'schema'> | undefined

  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>
  /**
   * An example of the object.
   */
  example: Maybe<Nullable extends true ? Record<string, unknown> | null : Record<string, unknown>>
  /**
   * Every entry of the schema's `examples` array (OpenAPI 3.1 and 3.2), in
   * document order. `nothing` when the schema has none. When the schema has no
   * `example`, `example` holds the first entry.
   */
  examples: Maybe<JsonValue[]>
  /**
   * The default value of the object.
   */
  default: Maybe<Nullable extends true ? Record<string, unknown> | null : Record<string, unknown>>
  /** Maximum number of properties allowed in the object */
  maxProperties: Maybe<number>
  /** Minimum number of properties required in the object */
  minProperties: Maybe<number>
  /** Whether the object is read-only */
  readOnly?: boolean
  /** Whether the object is write-only */
  writeOnly?: boolean
  /** Whether the object schema is deprecated */
  deprecated?: boolean
  /** Array of valid enum values for the object */
  enums: Maybe<Nullable extends true ? (Record<string, unknown> | null)[] : Record<string, unknown>[]>
  /**
   * The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2): the one
   * value the schema allows. `nothing` when the schema has no `const`. A
   * `const` also sets `enums` to that one value, so a one-value `enums` is not
   * always a `const`: a 3.0 one-value `enum` leaves `const` as `nothing`.
   */
  const: Maybe<Nullable extends true ? Record<string, unknown> | null : Record<string, unknown>>
  /**
   * Creates a new OasObject instance.
   *
   * @param fields - Object configuration fields
   *
   * @example
   * ```typescript
   * const userSchema = new OasObject({
   *   ...OasObject.filler,
   *   title: new Present('User'),
   *   properties: {
   *     id: new OasString({ ...OasString.filler, title: new Present('ID') }),
   *     name: new OasString({ ...OasString.filler, title: new Present('Name') })
   *   },
   *   required: ['id'],
   *   additionalProperties: false
   * });
   * ```
   */
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `undefined` otherwise.
   */
  not: OasUnknown | undefined = undefined

  constructor(fields: OasObjectFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.externalDocs = fields.externalDocs
    this.properties = fields.properties ?? emptyRecord
    this.required = fields.required ?? emptyArray
    this.additionalProperties = fields.additionalProperties
    this.nullable = fields.nullable
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.default = fields.default
    this.maxProperties = fields.maxProperties
    this.minProperties = fields.minProperties
    this.readOnly = fields.readOnly
    this.writeOnly = fields.writeOnly
    this.deprecated = fields.deprecated
    this.enums = fields.enums
    this.const = fields.const ?? nothing
  }

  /**
   * Creates a new empty OasObject with no properties.
   *
   * This factory method creates a non-nullable object with empty properties
   * and required arrays, useful as a starting point for dynamic object building.
   *
   * @returns A new empty OasObject instance
   *
   * @example
   * ```typescript
   * // Start with empty object and build up
   * let schema = OasObject.empty();
   *
   * schema = schema.addProperty({
   *   name: 'id',
   *   schema: new OasString(OasString.filler),
   *   required: true
   * });
   *
   * schema = schema.addProperty({
   *   name: 'name',
   *   schema: new OasString(OasString.filler),
   *   required: true
   * });
   * ```
   */
  static empty(): OasObject<false> {
    return new OasObject({
      title: nothing,
      description: nothing,
      default: nothing,
      enums: nothing,
      example: nothing,
      minProperties: nothing,
      maxProperties: nothing,
      nullable: false,
      properties: {},
      required: []
    })
  }

  /**
   * Adds a new property to the object.
   *
   * This method returns a new OasObject instance with the added property,
   * following an immutable pattern. If the property is marked as required,
   * it will be added to the required array.
   *
   * @param args - Property addition arguments
   * @param args.name - The name of the property to add
   * @param args.schema - The schema definition for the property
   * @param args.required - Whether the property should be required (default: false)
   * @returns A new OasObject with the added property
   *
   * @example Adding a simple property
   * ```typescript
   * const original = OasObject.empty();
   * const withName = original.addProperty({
   *   name: 'username',
   *   schema: new OasString({ ...OasString.filler, minLength: new Present(3) }),
   *   required: true
   * });
   *
   * console.log(withName.required); // ['username']
   * ```
   *
   * @example Chaining property additions
   * ```typescript
   * const userSchema = OasObject.empty()
   *   .addProperty({
   *     name: 'id',
   *     schema: new OasInteger(OasInteger.filler),
   *     required: true
   *   })
   *   .addProperty({
   *     name: 'email',
   *     schema: new OasString({ ...OasString.filler, format: new Present('email') }),
   *     required: true
   *   })
   *   .addProperty({
   *     name: 'age',
   *     schema: new OasInteger({ ...OasInteger.filler, minimum: new Present(0) }),
   *     required: false
   *   });
   * ```
   */
  addProperty({ name, schema, required }: AddPropertyArgs): OasObject {
    if (!schema) {
      return this
    }

    return new OasObject({
      title: this.title,
      description: this.description,
      properties: {
        ...this.properties,
        [name]: schema
      },
      required: required ? [...this.required, name] : this.required,
      additionalProperties: this.additionalProperties,
      nullable: this.nullable,
      extensionFields: this.extensionFields,
      // The limits, the default, the enum and the example describe the object as it was.
      default: nothing,
      enums: nothing,
      example: nothing,
      minProperties: nothing,
      maxProperties: nothing
    })
  }

  /**
   * Removes a property from the object.
   *
   * This method returns a new OasObject instance with the specified property
   * removed. If the property was required, it will also be removed from the
   * required array. If the property doesn't exist, returns the same instance.
   *
   * @param name - The name of the property to remove
   * @returns A new OasObject with the property removed, or the same instance if property doesn't exist
   *
   * @example
   * ```typescript
   * const userSchema = new OasObject({
   *   ...OasObject.filler,
   *   properties: {
   *     id: new OasString(OasString.filler),
   *     name: new OasString(OasString.filler),
   *     email: new OasString(OasString.filler),
   *     temporaryField: new OasString(OasString.filler)
   *   },
   *   required: ['id', 'name', 'temporaryField']
   * });
   *
   * // Remove temporary field
   * const cleanedSchema = userSchema.removeProperty('temporaryField');
   *
   * console.log(cleanedSchema.required); // ['id', 'name']
   * console.log('temporaryField' in cleanedSchema.properties); // false
   * ```
   */
  removeProperty(name: string): OasObject {
    if (!this.properties[name]) {
      return this
    }

    const { [name]: _removed, ...properties } = this.properties

    return new OasObject({
      title: this.title,
      description: this.description,
      properties,
      required: this.required.filter(n => n !== name),
      additionalProperties: this.additionalProperties,
      nullable: this.nullable,
      extensionFields: this.extensionFields,
      // The limits, the default, the enum and the example describe the object as it was.
      default: nothing,
      enums: nothing,
      example: nothing,
      minProperties: nothing,
      maxProperties: nothing
    })
  }

  isRef(): this is OasRef<'schema'> {
    return false
  }

  /** Whether the value is `readOnly`: sent by the API only, never in a request. */
  isReadOnly(): boolean {
    return this.readOnly === true
  }

  /** Whether the value is `writeOnly`: sent in a request only, never by the API. */
  isWriteOnly(): boolean {
    return this.writeOnly === true
  }

  /**
   * A copy of this schema with what `ref` adds at its site applied: its
   * `nullable`, `readOnly`, `writeOnly` and the keywords next to it (`SiblingKeywords`) that
   * this type takes, a sibling's value winning. A value that does not fit
   * this type is left out (the parser reports it). For `OasRef.resolve()`.
   * This schema does not change, and the copy shares its child schemas.
   */
  clone(ref?: OasRef<'schema'>): OasObject {
    const nullable = this.nullable || ref?.nullable || undefined
    const copy = new OasObject<boolean | undefined>({
      ...toSiblingAnnotations(this, ref),
      example: Maybe.fromUndefined(toSiblingValue(ref?.example, isObjectValue, nullable)).or(this.example),
      examples: Maybe.fromUndefined(ref?.examples).or(this.examples),
      externalDocs: this.externalDocs,
      properties: ref?.properties === undefined ? this.properties : { ...this.properties, ...ref.properties },
      required: ref?.required === undefined ? this.required : [...new Set([...this.required, ...ref.required])],
      additionalProperties: ref?.additionalProperties ?? this.additionalProperties,
      nullable,
      default: Maybe.fromUndefined(toSiblingValue(ref?.default, isObjectValue, nullable)).or(this.default),
      maxProperties: Maybe.fromUndefined(ref?.maxProperties).or(this.maxProperties),
      minProperties: Maybe.fromUndefined(ref?.minProperties).or(this.minProperties),
      readOnly: this.readOnly || ref?.readOnly || undefined,
      writeOnly: this.writeOnly || ref?.writeOnly || undefined,
      deprecated: ref?.deprecated ?? this.deprecated,
      enums: Maybe.fromUndefined(toSiblingEnums(ref?.enums, isObjectValue, nullable)).or(this.enums),
      const: Maybe.fromUndefined(toSiblingValue(ref?.const, isObjectValue, nullable)).or(this.const),
    })
    copy.stackTrail = this.stackTrail
    copy.not = this.not

    return copy
  }

  traverse(path: SchemaPath): OasSchema | OasRef<'schema'> {
    return traverseSchema(this, path)
  }

  resolve(): OasObject {
    return this
  }

  resolveOnce(): OasObject {
    return this
  }
}
