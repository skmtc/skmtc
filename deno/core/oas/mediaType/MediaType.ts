import type { Maybe } from '@/dsl/Nothing.ts'
import { emptyArray, emptyRecord } from '@/helpers/empty.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import type { OasExample } from '../example/Example.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasMediaType}.
 */
export type MediaTypeFields = {
  /** The media type string (e.g., 'application/json', 'text/xml') */
  mediaType: string
  /** The ref of the schema of the content. The parser makes that schema a component. */
  schema: Maybe<OasRef<'schema'>>
  /** The schema of each item in a sequential media type (OpenAPI 3.2) */
  itemSchema: Maybe<OasFlatSchema | OasRef<'schema'>>
  /** Example values for the media type */
  examples?: Readonly<Record<string, OasExample | OasRef<'example'>>> | undefined
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Encoding information for multipart or form data */
  encoding?: Readonly<Record<string, unknown>> | undefined
  /** Positional Encoding Objects for a multipart array (OpenAPI 3.2) */
  prefixEncoding?: readonly Record<string, unknown>[] | undefined
  /** Encoding Object for each array item (OpenAPI 3.2) */
  itemEncoding: Maybe<Record<string, unknown>>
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
 * import { OasExample, OasMediaType, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // The parser makes an object schema a component schema, and the media
 * // type has a `$ref` to it: here `#/components/schemas/User`.
 * declare const userRef: OasRef<'schema'>
 *
 * const jsonContent = new OasMediaType({
 *   itemSchema: nothing,
 *   itemEncoding: nothing,
 *   mediaType: 'application/json',
 *   schema: new Present(userRef),
 *   examples: {
 *     user: new OasExample({
 *       dataValue: nothing,
 *       serializedValue: nothing,
 *       externalValue: nothing,
 *       summary: new Present('Sample user'),
 *       description: nothing,
 *       value: new Present({ name: 'John Doe', email: 'john@example.com' })
 *     })
 *   }
 * });
 * ```
 *
 * @example File upload with multipart form data
 * ```typescript
 * import { OasMediaType, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // A `$ref` to an object schema with a `file` property of format `binary`
 * declare const uploadRef: OasRef<'schema'>
 *
 * const fileUpload = new OasMediaType({
 *   itemSchema: nothing,
 *   itemEncoding: nothing,
 *   mediaType: 'multipart/form-data',
 *   schema: new Present(uploadRef),
 *   encoding: {
 *     file: {
 *       contentType: 'image/png, image/jpeg',
 *       style: 'form'
 *     }
 *   }
 * });
 * ```
 *
 * @example XML content
 * ```typescript
 * import { OasExample, OasMediaType, nothing, Present } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // A `$ref` to `#/components/schemas/Product`
 * declare const productRef: OasRef<'schema'>
 *
 * const xmlContent = new OasMediaType({
 *   itemSchema: nothing,
 *   itemEncoding: nothing,
 *   mediaType: 'application/xml',
 *   schema: new Present(productRef),
 *   examples: {
 *     sample: new OasExample({
 *       dataValue: nothing,
 *       serializedValue: nothing,
 *       externalValue: nothing,
 *       summary: nothing,
 *       description: nothing,
 *       value: new Present('<product><name>Widget</name><price>19.99</price></product>')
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
  /**
   * The ref of the schema of the content. The parser makes that schema a
   * component, whatever its kind. `nothing` when the media type has no schema.
   */
  schema: Maybe<OasRef<'schema'>>
  /** The schema of each item in a sequential media type (OpenAPI 3.2). `nothing` when it has none. */
  itemSchema: Maybe<OasFlatSchema | OasRef<'schema'>>
  /** Example values demonstrating the media type content */
  examples: Readonly<Record<string, OasExample | OasRef<'example'>>>
  /** Custom extension fields (x-* properties) defined for this media type */
  extensionFields: Readonly<Record<string, unknown>>
  /** Encoding information for multipart and form data serialization */
  encoding: Readonly<Record<string, unknown>>
  /** Positional Encoding Objects for a multipart array (OpenAPI 3.2), stored as-is */
  prefixEncoding: readonly Record<string, unknown>[]
  /** Encoding Object for each array item (OpenAPI 3.2), stored as-is. `nothing` when it has none. */
  itemEncoding: Maybe<Record<string, unknown>>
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
}
