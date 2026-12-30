import { emptyRecord } from '@/helpers/empty.ts'
import { type Maybe, Nothing, nothing } from '@/dsl/Nothing.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasParameterLocation, OasParameterStyle } from './parameter-types.ts'
import type { OasMediaType } from '../mediaType/MediaType.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasExample } from '../example/Example.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import { leftOutFlags, type LeftOutFlags, toLeftOutFlags, toWrittenFields } from '@/oas/writtenFlags.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toContentSchema } from '@/oas/mediaType/toContentSchema.ts'

// @TODO It might be a good idea to set up separate classes for
// path, query, header, and cookie parameters

/**
 * Constructor fields for {@link OasParameter}.
 */
export type ParameterFields = {
  /** The name of the parameter */
  name: string
  /** The location of the parameter (path, query, header, cookie) */
  location: OasParameterLocation
  /** A brief description of the parameter */
  description: Maybe<string>
  /** Determines whether this parameter is mandatory */
  required?: boolean
  /** Specifies that the parameter is deprecated */
  deprecated?: boolean
  /** Whether to allow empty values for the parameter */
  allowEmptyValue?: boolean
  /** Whether reserved characters are allowed in the parameter value */
  allowReserved?: boolean
  /** The schema defining the parameter's data type */
  schema: Maybe<OasFlatSchema | OasRef<'schema'>>
  /** Example values for the parameter */
  examples?: Readonly<Record<string, OasExample | OasRef<'example'>>>
  /** Media type definitions for the parameter content */
  content?: Readonly<Record<string, OasMediaType>>
  /** The serialization style for the parameter */
  style: Maybe<OasParameterStyle>
  /** Whether to explode parameter values. Left out, it is the default of `style`. */
  explode?: boolean
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/** The `explode` that OpenAPI gives a parameter that does not write one. `cookie` is a style of OpenAPI 3.2. */
const toDefaultExplode = (style: Maybe<OasParameterStyle>): boolean =>
  style.map(value => value === 'form' || value === 'cookie').valueOr(false)

/**
 * Represents a Parameter Object in the OpenAPI Specification.
 *
 * The `OasParameter` class encapsulates the definition of a single operation parameter,
 * including its location, data type, validation rules, and serialization behavior.
 * Parameters can be located in the path, query string, headers, or cookies.
 *
 * This class provides comprehensive support for parameter validation, serialization
 * styles, and complex data types through schema definitions or content specifications.
 *
 * ## Key Features
 *
 * - **Location Support**: Path, query, header, and cookie parameters
 * - **Schema Validation**: Comprehensive data type validation through schemas
 * - **Serialization Styles**: Various parameter serialization formats
 * - **Content Types**: Support for complex parameter content with media types
 * - **Examples & Documentation**: Parameter examples and descriptive documentation
 * - **Advanced Options**: Empty values, reserved characters, and explode behavior
 *
 * @example Basic path parameter
 * ```typescript
 * import { OasParameter, OasString, Present, nothing } from '@skmtc/core';
 *
 * const userIdParam = new OasParameter({
 *   name: 'userId',
 *   location: 'path',
 *   description: new Present('Unique identifier for the user'),
 *   required: true,
 *   schema: new Present(new OasString({
 *     title: nothing,
 *     description: nothing,
 *     format: nothing,
 *     default: nothing,
 *     pattern: new Present('^[0-9a-f]{24}$'),
 *     enums: nothing,
 *     maxLength: nothing,
 *     minLength: nothing,
 *     example: new Present('507f1f77bcf86cd799439011')
 *   })),
 *   style: new Present('simple'),
 *   explode: false
 * });
 *
 * // Used in path: /users/{userId}
 * ```
 *
 * @example Query parameter with validation
 * ```typescript
 * import { OasExample, OasInteger, OasParameter, Present, nothing } from '@skmtc/core';
 *
 * const toExample = (value: number) => new OasExample({ dataValue: nothing, serializedValue: nothing, externalValue: nothing, summary: nothing, description: nothing, value: new Present(value) })
 *
 * const pageSizeParam = new OasParameter({
 *   name: 'pageSize',
 *   location: 'query',
 *   description: new Present('Number of items to return per page'),
 *   required: false,
 *   schema: new Present(new OasInteger({
 *     title: nothing,
 *     description: nothing,
 *     format: nothing,
 *     default: new Present(20),
 *     enums: nothing,
 *     example: nothing,
 *     multipleOf: nothing,
 *     maximum: new Present(100),
 *     minimum: new Present(1)
 *   })),
 *   style: new Present('form'),
 *   explode: true,
 *   examples: {
 *     small: toExample(10),
 *     medium: toExample(25),
 *     large: toExample(50)
 *   }
 * });
 *
 * // Used in query: ?pageSize=20
 * ```
 *
 * @example Complex parameter with content
 * ```typescript
 * import { OasMediaType, OasParameter, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // A `$ref` to an object schema with `category` and `priceRange`
 * declare const filterRef: OasRef<'schema'>
 *
 * const filterParam = new OasParameter({
 *   schema: nothing,
 *   name: 'filter',
 *   location: 'query',
 *   description: new Present('Complex filter object'),
 *   required: false,
 *   content: {
 *     'application/json': new OasMediaType({ itemSchema: nothing, itemEncoding: nothing, mediaType: 'application/json', schema: new Present(filterRef) })
 *   },
 *   style: new Present('deepObject'),
 *   explode: true
 * });
 *
 * // Used as: ?filter[category]=electronics&filter[priceRange][min]=100
 * ```
 *
 * @example Array parameter with explode
 * ```typescript
 * import { OasArray, OasParameter, Present, nothing } from '@skmtc/core';
 * import type { OasString } from '@skmtc/core';
 *
 * declare const tagSchema: OasString
 *
 * const tagsParam = new OasParameter({
 *   name: 'tags',
 *   location: 'query',
 *   description: new Present('Filter by multiple tags'),
 *   required: false,
 *   schema: new Present(new OasArray({
 *     items: tagSchema,
 *     title: nothing,
 *     description: nothing,
 *     example: nothing,
 *     maxItems: new Present(10),
 *     minItems: new Present(1),
 *     enums: nothing,
 *     defaultValue: nothing
 *   })),
 *   style: new Present('form'),
 *   explode: true // Results in: ?tags=tech&tags=api&tags=rest
 * });
 *
 * // Without explode: ?tags=tech,api,rest
 * // With explode: ?tags=tech&tags=api&tags=rest
 * ```
 */
export class OasParameter extends OasBase {
  /** Type identifier for OAS parameter objects */
  oasType: 'parameter' = 'parameter'
  /** The name of the parameter */
  name: string
  /** Where the parameter is located (path, query, header, cookie) */
  location: OasParameterLocation
  /** A brief description of the parameter's purpose and usage */
  description: Maybe<string>
  /** Whether the operation needs this parameter. The default is `false`; the parser gives `true` for a path parameter. */
  required: boolean
  /** Whether the parameter is deprecated. The default is `false`. */
  deprecated: boolean
  /** Whether the parameter can be sent with an empty value. The default is `false`. */
  allowEmptyValue: boolean
  /** Whether reserved characters are allowed in parameter values. The default is `false`. */
  allowReserved: boolean
  /** The schema defining the parameter's data type and validation rules. `nothing` when `content` gives it: read {@link toSchema}. */
  schema: Maybe<OasFlatSchema | OasRef<'schema'>>
  /** Example values demonstrating parameter usage */
  examples: Readonly<Record<string, OasExample | OasRef<'example'>>>
  /** Media type definitions for complex parameter content */
  content: Readonly<Record<string, OasMediaType>>
  /**
   * The serialization style for the parameter (form, simple, etc.). The parser
   * gives the default of the location, so it is `nothing` only for a
   * `querystring` parameter, which its `content` serializes.
   */
  style: Maybe<OasParameterStyle>
  /**
   * Whether to explode parameter values into separate key-value pairs. The
   * default is `true` for the styles `form` and `cookie`, and `false` for each
   * other style and for a `querystring` parameter, which has none.
   */
  explode: boolean
  /** Custom extension fields (x-* properties) defined for this parameter */
  extensionFields: Readonly<Record<string, unknown>>
  /** The flags that were left out, for `toJSON`: see {@link toWrittenFlag}. */
  readonly [leftOutFlags]: LeftOutFlags

  /**
   * Creates a new OasParameter instance.
   *
   * @param fields - Parameter configuration fields including name, location, schema, and serialization options
   */
  constructor(fields: ParameterFields, context?: ParseContextType) {
    super(context)
    this.name = fields.name
    this.location = fields.location
    this.style = fields.style
    this.explode = fields.explode ?? toDefaultExplode(fields.style)
    this.description = fields.description
    this.required = fields.required ?? false
    this.deprecated = fields.deprecated ?? false
    this.allowEmptyValue = fields.allowEmptyValue ?? false
    this.allowReserved = fields.allowReserved ?? false
    this.schema = fields.schema
    this.examples = fields.examples ?? emptyRecord
    this.content = fields.content ?? emptyRecord
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this[leftOutFlags] = toLeftOutFlags(fields, ['required', 'deprecated', 'allowEmptyValue', 'allowReserved', 'explode'])
  }

  /**
   * Determines if this parameter is a reference object.
   *
   * @returns Always false since this is a concrete parameter instance, not a reference
   */
  isRef(): this is OasRef<'parameter'> {
    return false
  }

  /** Always `false`: `readOnly` is a schema keyword. */
  isReadOnly(): boolean {
    return false
  }

  /** Always `false`: `writeOnly` is a schema keyword. */
  isWriteOnly(): boolean {
    return false
  }

  /**
   * Resolves this parameter object.
   *
   * @returns The parameter instance itself since it's already a concrete object
   */
  resolve(): OasParameter {
    return this
  }

  /**
   * Resolves this parameter object one level.
   *
   * @returns The parameter instance itself since it's already a concrete object
   */
  resolveOnce(): OasParameter {
    return this
  }

  /**
   * Extracts the schema for this parameter.
   *
   * Returns the direct schema if available, or extracts schema from content
   * for the specified media type. When `content` has exactly one entry, its
   * schema is used whatever the media type.
   *
   * @param mediaType - Media type to extract schema from when using content definitions, an exact lookup. Omitted: the JSON media type (`application/json`, else the first JSON-like type, else `*\/*`).
   * @returns The parameter's schema object
   * @throws Error if the parameter has neither schema nor content, or no schema is found for the specified media type
   */
  toSchema(mediaType?: string): OasFlatSchema | OasRef<'schema'> {
    if (!Nothing.is(this.schema)) {
      return this.schema.inner
    }

    const contentEntries = Object.values(this.content)

    if (contentEntries.length === 0) {
      throw new Error(`Parameter '${this.name}' in ${this.location} has neither schema nor content`)
    }

    const onlyEntry = contentEntries.length === 1 ? contentEntries[0] : undefined

    const schema = toContentSchema(this.content, mediaType).or(onlyEntry?.schema ?? nothing)

    if (Nothing.is(schema)) {
      throw new Error(
        mediaType === undefined
          ? 'Schema not found for a JSON media type'
          : `Schema not found for media type "${mediaType}"`
      )
    }

    return schema.inner
  }

  /** The fields for `JSON.stringify`. A flag that was left out is not written. */
  toJSON(): object {
    return toWrittenFields(this)
  }
}
