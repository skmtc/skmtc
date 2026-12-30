import { emptyArray, emptyRecord } from '@/helpers/empty.ts'
import { type Maybe, nothing, Present } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { removeLimitedExamples, toSiteExamples, toSiblingAnnotations, toSiblingEnums, toSiblingValue, isObjectValue, toSiblings } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasExternalDocs } from '../externalDocs/ExternalDocs.ts'
import type { OasSchema } from '../schema/Schema.ts'
import type { CustomValue } from '../../dsl/CustomValue.ts'
import { OasBase } from '@/types/OasBase.ts'
import { leftOutFlags, type LeftOutFlags, toLeftOutFlags, toWrittenFields, toWrittenFlag } from '@/oas/writtenFlags.ts'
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
  externalDocs: Maybe<OasExternalDocs>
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
 * import { OasObject, OasString, Present, nothing } from '@skmtc/core';
 *
 * const toString = (title: string, format?: string) =>
 *   new OasString({
 *     title: new Present(title),
 *     description: nothing,
 *     format: format === undefined ? nothing : new Present(format),
 *     default: nothing,
 *     pattern: nothing,
 *     enums: nothing,
 *     maxLength: nothing,
 *     minLength: nothing,
 *     example: nothing
 *   })
 *
 * const userObject = new OasObject({
 *   externalDocs: nothing,
 *   title: new Present('User'),
 *   description: new Present('A user in the system'),
 *   default: nothing,
 *   maxProperties: nothing,
 *   minProperties: nothing,
 *   enums: nothing,
 *   example: nothing,
 *   properties: {
 *     id: toString('User ID'),
 *     name: toString('Full Name'),
 *     email: toString('Email', 'email')
 *   },
 *   required: ['id', 'name'],
 *   additionalProperties: false
 * });
 * ```
 *
 * @example Dynamic property management
 * ```typescript
 * import { OasObject } from '@skmtc/core';
 * import type { OasRef, OasString } from '@skmtc/core';
 *
 * // A string schema, and a `$ref` to the component schema `Metadata`
 * declare const idSchema: OasString
 * declare const metadataRef: OasRef<'schema'>
 *
 * const schema = OasObject.empty()
 *   .addProperty({ name: 'id', schema: idSchema, required: true })
 *   .addProperty({ name: 'metadata', schema: metadataRef, required: false });
 *
 * // Remove a property
 * const withoutMetadata = schema.removeProperty('metadata');
 * ```
 *
 * @example Record-style object (additional properties)
 * ```typescript
 * import { OasObject, Present, nothing } from '@skmtc/core';
 * import type { OasString } from '@skmtc/core';
 *
 * declare const valueSchema: OasString
 *
 * const recordObject = new OasObject({
 *   externalDocs: nothing,
 *   title: new Present('StringMap'),
 *   description: new Present('A map of string keys to string values'),
 *   default: nothing,
 *   maxProperties: nothing,
 *   minProperties: new Present(1), // At least one property required
 *   enums: nothing,
 *   example: nothing,
 *   additionalProperties: valueSchema // Any string key -> string value
 * });
 *
 * // This allows: { [key: string]: string }
 * ```
 *
 * @example Nullable object support
 * ```typescript
 * import { OasObject, Present, nothing } from '@skmtc/core';
 * import type { OasString } from '@skmtc/core';
 *
 * declare const nameSchema: OasString
 *
 * const nullableUser = new OasObject<true>({
 *   externalDocs: nothing,
 *   title: nothing,
 *   description: nothing,
 *   default: new Present(null), // Can have null default when nullable
 *   maxProperties: nothing,
 *   minProperties: nothing,
 *   enums: nothing,
 *   example: nothing,
 *   nullable: true,
 *   properties: {
 *     name: nameSchema
 *   }
 * });
 *
 * // This represents: { name: string } | null
 * ```
 */
export class OasObject<Nullable extends boolean | undefined = boolean | undefined> extends OasBase {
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
  externalDocs: Maybe<OasExternalDocs>
  /**
   * Indicates whether value can be null.
   */
  nullable: NonNullable<Nullable> | false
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
  readOnly: boolean
  /** Whether the object is write-only */
  writeOnly: boolean
  /** Whether the object schema is deprecated */
  deprecated: boolean
  /** Array of valid enum values for the object */
  enums: Maybe<Nullable extends true ? (Record<string, unknown> | null)[] : Record<string, unknown>[]>
  /**
   * Creates a new OasObject instance.
   *
   * @param fields - Object configuration fields
   *
   * @example
   * ```typescript
   * import { OasObject, Present, nothing } from '@skmtc/core';
   * import type { OasString } from '@skmtc/core';
   *
   * declare const idSchema: OasString
   * declare const nameSchema: OasString
   *
   * const userSchema = new OasObject({
   *   externalDocs: nothing,
   *   title: new Present('User'),
   *   description: nothing,
   *   default: nothing,
   *   maxProperties: nothing,
   *   minProperties: nothing,
   *   enums: nothing,
   *   example: nothing,
   *   properties: {
   *     id: idSchema,
   *     name: nameSchema
   *   },
   *   required: ['id'],
   *   additionalProperties: false
   * });
   * ```
   */
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `nothing` otherwise.
   */
  not: Maybe<OasUnknown> = nothing

  /** The flags that were left out, for `toJSON`: see {@link toWrittenFlag}. */
  readonly [leftOutFlags]: LeftOutFlags

  /** The schema that {@link toRecordValue} gives for `additionalProperties: true`, made on the first call. */
  #anyValue: OasUnknown | undefined

  constructor(fields: OasObjectFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.externalDocs = fields.externalDocs
    this.properties = fields.properties ?? emptyRecord
    this.required = fields.required ?? emptyArray
    this.additionalProperties = fields.additionalProperties
    this.nullable = fields.nullable ?? false
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.default = fields.default
    this.maxProperties = fields.maxProperties
    this.minProperties = fields.minProperties
    this.readOnly = fields.readOnly ?? false
    this.writeOnly = fields.writeOnly ?? false
    this.deprecated = fields.deprecated ?? false
    this.enums = fields.enums
    this[leftOutFlags] = toLeftOutFlags(fields, ['nullable', 'readOnly', 'writeOnly', 'deprecated'])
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
   * import { OasObject } from '@skmtc/core';
   * import type { OasString } from '@skmtc/core';
   *
   * declare const idSchema: OasString
   * declare const nameSchema: OasString
   *
   * // Start with empty object and build up
   * const schema = OasObject.empty()
   *   .addProperty({ name: 'id', schema: idSchema, required: true })
   *   .addProperty({ name: 'name', schema: nameSchema, required: true });
   * ```
   */
  static empty(): OasObject<false> {
    return new OasObject({
      title: nothing,
      description: nothing,
      externalDocs: nothing,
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
   * import { OasObject } from '@skmtc/core';
   * import type { OasString } from '@skmtc/core';
   *
   * // A string schema with `minLength: 3`
   * declare const usernameSchema: OasString
   *
   * const original = OasObject.empty();
   * const withName = original.addProperty({
   *   name: 'username',
   *   schema: usernameSchema,
   *   required: true
   * });
   *
   * console.log(withName.required); // ['username']
   * ```
   *
   * @example Chaining property additions
   * ```typescript
   * import { OasObject } from '@skmtc/core';
   * import type { OasInteger, OasString } from '@skmtc/core';
   *
   * declare const idSchema: OasInteger
   * declare const emailSchema: OasString
   * declare const ageSchema: OasInteger
   *
   * const userSchema = OasObject.empty()
   *   .addProperty({ name: 'id', schema: idSchema, required: true })
   *   .addProperty({ name: 'email', schema: emailSchema, required: true })
   *   .addProperty({ name: 'age', schema: ageSchema, required: false });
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
      nullable: toWrittenFlag(this, 'nullable'),
      extensionFields: this.extensionFields,
      // The external documentation, the limits, the default, the enum and the example describe the object as it was.
      externalDocs: nothing,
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
   * import { OasObject, nothing } from '@skmtc/core';
   * import type { OasString } from '@skmtc/core';
   *
   * declare const stringSchema: OasString
   *
   * const userSchema = new OasObject({
   *   externalDocs: nothing,
   *   title: nothing,
   *   description: nothing,
   *   default: nothing,
   *   maxProperties: nothing,
   *   minProperties: nothing,
   *   enums: nothing,
   *   example: nothing,
   *   properties: {
   *     id: stringSchema,
   *     name: stringSchema,
   *     email: stringSchema,
   *     temporaryField: stringSchema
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
      nullable: toWrittenFlag(this, 'nullable'),
      extensionFields: this.extensionFields,
      // The external documentation, the limits, the default, the enum and the example describe the object as it was.
      externalDocs: nothing,
      default: nothing,
      enums: nothing,
      example: nothing,
      minProperties: nothing,
      maxProperties: nothing
    })
  }

  /**
   * The schema of the values of the map part: the keys that `properties` does
   * not name. `nothing` when the document gives the object no map part
   * (`additionalProperties` is absent or `false`, which {@link isClosed} tells
   * apart). `additionalProperties: true` gives an `OasUnknown`, as an empty
   * schema does, and the same one on each call.
   *
   * @example
   * ```typescript
   * import { OasObject } from '@skmtc/core';
   *
   * declare const schema: OasObject
   *
   * const valueType = schema.toRecordValue().map(value => value.type).valueOr('no map part')
   * ```
   */
  toRecordValue(): Maybe<OasFlatSchema | OasRef<'schema'>> {
    switch (this.additionalProperties) {
      case undefined:
      case false:
        return nothing
      case true:
        this.#anyValue ??= toAnyValue(toKeywordTrail(this.stackTrail))
        return new Present(this.#anyValue)
      default:
        return new Present(this.additionalProperties)
    }
  }

  /** True when the document says that the object has no other keys: `additionalProperties: false`. */
  get isClosed(): boolean {
    return this.additionalProperties === false
  }

  isRef(): this is OasRef<'schema'> {
    return false
  }

  /** Whether the value is `readOnly`: sent by the API only, never in a request. */
  isReadOnly(): boolean {
    return this.readOnly
  }

  /** Whether the value is `writeOnly`: sent in a request only, never by the API. */
  isWriteOnly(): boolean {
    return this.writeOnly
  }

  /**
   * A copy of this schema with what `ref` adds at its site applied: its
   * `nullable`, `readOnly`, `writeOnly` and the keywords next to it (`SiblingKeywords`) that
   * this type takes, a sibling's value winning. A value that does not fit
   * this type is left out (the parser reports it). For `OasRef.resolve()`.
   * This schema does not change, and the copy shares its child schemas.
   */
  clone(ref?: OasRef<'schema'>): OasObject {
    const siblings = toSiblings(ref?.siblings)
    const nullable = this.nullable || siblings.nullable || undefined
    // The `example` and `examples` of `ref` that this schema takes. With these, the copy has none from this schema.
    const site = toSiteExamples({ siblings, check: isObjectValue, nullable })
    const { example, examples } = site.valueOr(this)
    const copy = new OasObject<boolean | undefined>({
      ...toSiblingAnnotations(this, siblings),
      example,
      examples,
      externalDocs: this.externalDocs,
      properties: { ...this.properties, ...siblings.properties.valueOr({}) },
      required: siblings.required.map(names => [...new Set([...this.required, ...names])]).valueOr(this.required),
      additionalProperties: siblings.additionalProperties ?? this.additionalProperties,
      nullable,
      default: toSiblingValue(siblings.default, isObjectValue, nullable).or(this.default),
      maxProperties: siblings.maxProperties.or(this.maxProperties),
      minProperties: siblings.minProperties.or(this.minProperties),
      readOnly: this.readOnly || siblings.readOnly || undefined,
      writeOnly: this.writeOnly || siblings.writeOnly || undefined,
      deprecated: siblings.deprecated ?? toWrittenFlag(this, 'deprecated'),
      enums: toSiblingEnums(siblings.enums, isObjectValue, nullable).or(this.enums),
    })
    copy.stackTrail = this.stackTrail
    copy.not = this.not

    if (ref !== undefined && siblings.additionalProperties === true) {
      // The keyword is next to `ref`, and not in this schema. `ref` does not keep the
      // trail of the keyword, so the value is at the reference.
      copy.#anyValue = toAnyValue(ref.stackTrail)
    }

    if (site.isNothing()) {
      // Keywords of `ref` that limit the values make a new schema, which the examples of this one do not describe.
      removeLimitedExamples({ copy, target: this, siblings })
    }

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

  /** The fields for `JSON.stringify`. A flag that was left out is not written. */
  toJSON(): object {
    return toWrittenFields(this)
  }
}

/** The schema of `additionalProperties: true`, at `stackTrail`. */
const toAnyValue = (stackTrail: StackTrail): OasUnknown => {
  const anyValue = new OasUnknown({ title: nothing, description: nothing, example: nothing })
  anyValue.stackTrail = stackTrail

  return anyValue
}

/** The trail of `additionalProperties` in the object at `objectTrail`. An object that no document has has the empty trail, and so has its keyword. */
const toKeywordTrail = (objectTrail: StackTrail): StackTrail =>
  objectTrail.isEmpty() ? objectTrail : objectTrail.append('additionalProperties')
