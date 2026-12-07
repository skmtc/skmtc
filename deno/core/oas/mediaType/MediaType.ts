import { emptyArray, emptyRecord } from '@/helpers/empty.ts'
import { omitEmpty } from '@/helpers/omitEmpty.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import type { OasExample } from '../example/Example.ts'
import type { ToJsonSchemaOptions } from '../schema/Schema.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasMediaType}.
 */
export type MediaTypeFields = {
  /** The media type string (e.g., 'application/json', 'text/xml') */
  mediaType: string
  /** The schema defining the structure of the content */
  schema?: OasSchema | OasRef<'schema'> | undefined
  /** The schema of each item in a sequential media type (OpenAPI 3.2) */
  itemSchema?: OasSchema | OasRef<'schema'> | undefined
  /** Example values for the media type */
  examples?: Readonly<Record<string, OasExample | OasRef<'example'>>> | undefined
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Encoding information for multipart or form data */
  encoding?: Readonly<Record<string, unknown>> | undefined
  /** Positional Encoding Objects for a multipart array (OpenAPI 3.2) */
  prefixEncoding?: readonly Record<string, unknown>[] | undefined
  /** Encoding Object for each array item (OpenAPI 3.2) */
  itemEncoding?: Record<string, unknown> | undefined
}

/**
 * Represents a Media Type Object in the OpenAPI Specification.
 *
 * The `OasMediaType` class encapsulates the definition of content for different
 * media types in request bodies and responses. It defines the structure, format,
 * and validation rules for content using schemas and provides examples for
 * documentation and testing purposes.
 *
 * This class supports various content types including JSON, XML, form data,
 * file uploads, and binary content, making it essential for describing API
 * request and response payloads.
 *
 * ## Key Features
 *
 * - **Schema Validation**: Define content structure through OpenAPI schemas
 * - **Multiple Examples**: Rich example support for documentation and testing
 * - **Encoding Support**: Handle multipart and form data encoding
 * - **Content Type Support**: JSON, XML, binary, form data, and more
 * - **Reference Integration**: Work seamlessly with schema references
 *
 * @example JSON content type
 * ```typescript
 * import { OasMediaType, OasObject, OasString } from '@skmtc/core';
 *
 * const jsonContent = new OasMediaType({
 *   mediaType: 'application/json',
 *   schema: new OasObject({
 *     properties: {
 *       name: new OasString(),
 *       email: new OasString({ format: 'email' })
 *     }
 *   }),
 *   examples: {
 *     user: new OasExample({
 *       summary: 'Sample user',
 *       value: { name: 'John Doe', email: 'john@example.com' }
 *     })
 *   }
 * });
 * ```
 *
 * @example File upload with multipart form data
 * ```typescript
 * const fileUpload = new OasMediaType({
 *   mediaType: 'multipart/form-data',
 *   schema: new OasObject({
 *     properties: {
 *       file: new OasString({ format: 'binary' }),
 *       description: new OasString()
 *     }
 *   }),
 *   encoding: {
 *     file: {
 *       contentType: 'image/png, image/jpeg',
 *       style: 'form'
 *     }
 *   }
 * });
 * ```
 *
 * @example XML content with namespace
 * ```typescript
 * const xmlContent = new OasMediaType({
 *   mediaType: 'application/xml',
 *   schema: new OasObject({
 *     properties: {
 *       product: new OasRef({ $ref: '#/components/schemas/Product' })
 *     }
 *   }),
 *   examples: {
 *     sample: new OasExample({
 *       value: '<product><name>Widget</name><price>19.99</price></product>'
 *     })
 *   }
 * });
 * ```
 */
export class OasMediaType extends OasBase {
  /** Type identifier for this OAS media type */
  oasType: 'mediaType' = 'mediaType'
  /** The media type identifier (e.g., 'application/json', 'text/xml') */
  mediaType: string
  /** The schema defining the structure and validation rules for the content */
  schema: OasSchema | OasRef<'schema'> | undefined
  /** The schema of each item in a sequential media type (OpenAPI 3.2) */
  itemSchema: OasSchema | OasRef<'schema'> | undefined
  /** Example values demonstrating the media type content */
  examples: Readonly<Record<string, OasExample | OasRef<'example'>>>
  /** Custom extension fields (x-* properties) defined for this media type */
  extensionFields: Readonly<Record<string, unknown>>
  /** Encoding information for multipart and form data serialization */
  encoding: Readonly<Record<string, unknown>>
  /** Positional Encoding Objects for a multipart array (OpenAPI 3.2), stored as-is */
  prefixEncoding: readonly Record<string, unknown>[]
  /** Encoding Object for each array item (OpenAPI 3.2), stored as-is */
  itemEncoding?: Record<string, unknown> | undefined
  /**
   * Creates a new OasMediaType instance.
   *
   * @param fields - Media type configuration including content schema, examples, and encoding
   */
  constructor(fields: MediaTypeFields, context?: ParseContextType) {
    super(context)
    this.mediaType = fields.mediaType
    this.schema = fields.schema
    this.itemSchema = fields.itemSchema
    this.examples = fields.examples ?? emptyRecord
    this.encoding = fields.encoding ?? emptyRecord
    this.prefixEncoding = fields.prefixEncoding ?? emptyArray
    this.itemEncoding = fields.itemEncoding
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }

  /**
   * Converts this OAS media type to an OpenAPI v3 JSON schema representation.
   *
   * @param options - Conversion options including reference handling and formatting preferences
   * @returns OpenAPI v3 media type object with schema and examples
   */
  toJsonSchema(options: ToJsonSchemaOptions): OpenAPIV3.MediaTypeObject {
    return {
      schema: this.schema?.toJsonSchema(options),
      examples: omitEmpty(Object.fromEntries(Object.entries(this.examples).map(([name, example]) => [name, example.toJsonSchema(options)])))
    }
  }
}
