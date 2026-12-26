import { emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasMediaType } from '../mediaType/MediaType.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toJsonContent } from '@/oas/mediaType/jsonMediaType.ts'
import { toContentSchema } from '@/oas/mediaType/toContentSchema.ts'
import type { JsonContent } from '@/oas/mediaType/jsonMediaType.ts'

/**
 * Constructor fields for {@link OasRequestBody}.
 */
export type RequestBodyFields = {
  /** A description of the request body */
  description: Maybe<string>
  /** Request content for different media types */
  content: Record<string, OasMediaType>
  /** Whether the request body is required */
  required?: boolean | undefined
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents a Request Body Object in the OpenAPI Specification.
 *
 * The `OasRequestBody` class encapsulates the definition of a request body that
 * can be sent with HTTP operations. It supports multiple content types, schema
 * validation, and can be marked as required or optional. Request bodies are
 * commonly used with POST, PUT, PATCH, and sometimes DELETE operations.
 *
 * This class provides comprehensive support for request body definitions with
 * typed content, multiple media type representations, and proper validation.
 *
 * ## Key Features
 *
 * - **Multiple Content Types**: Support for JSON, XML, form data, binary, and more
 * - **Schema Validation**: Typed request bodies through schema definitions
 * - **Required/Optional**: Control whether the request body is mandatory
 * - **Reference Support**: Can reference reusable request body components
 * - **Documentation**: Rich description support for API documentation
 * - **Media Type Flexibility**: Different schemas for different content types
 *
 * @example Basic JSON request body
 * ```typescript
 * import { OasRequestBody, OasMediaType, Present } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // The parser makes an object schema a component schema, and the media
 * // type has a `$ref` to it: here `#/components/schemas/NewUser`.
 * declare const newUserRef: OasRef<'schema'>
 *
 * const createUserRequest = new OasRequestBody({
 *   description: new Present('User data for creating a new user account'),
 *   required: true,
 *   content: {
 *     'application/json': new OasMediaType({ mediaType: 'application/json', schema: newUserRef })
 *   }
 * });
 * ```
 *
 * @example Multiple content types
 * ```typescript
 * import { OasRequestBody, OasMediaType, OasString, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // A `$ref` to `#/components/schemas/Product`
 * declare const productRef: OasRef<'schema'>
 *
 * const multiFormatRequest = new OasRequestBody({
 *   description: new Present('Product data in multiple formats'),
 *   required: true,
 *   content: {
 *     'application/json': new OasMediaType({ mediaType: 'application/json', schema: productRef }),
 *     'application/xml': new OasMediaType({ mediaType: 'application/xml', schema: productRef }),
 *     'application/octet-stream': new OasMediaType({
 *       mediaType: 'application/octet-stream',
 *       schema: new OasString({
 *         title: nothing,
 *         description: new Present('Raw binary file content'),
 *         format: new Present('binary'),
 *         default: nothing,
 *         pattern: nothing,
 *         enums: nothing,
 *         maxLength: nothing,
 *         minLength: nothing,
 *         example: nothing
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example Optional request body for updates
 * ```typescript
 * import { OasRequestBody, OasMediaType, Present } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // A `$ref` to an object schema with no required properties
 * declare const userPatchRef: OasRef<'schema'>
 *
 * const updateUserRequest = new OasRequestBody({
 *   description: new Present('Partial user data for updates (all fields optional)'),
 *   required: false, // Request body itself is optional
 *   content: {
 *     'application/json': new OasMediaType({ mediaType: 'application/json', schema: userPatchRef })
 *   }
 * });
 * ```
 *
 * @example Using in operation definitions
 * ```typescript
 * import { OasMediaType, OasOperation, OasResponse, Present, nothing } from '@skmtc/core';
 * import type { OasRef, OasRequestBody } from '@skmtc/core';
 *
 * declare const createProductRequest: OasRequestBody
 * // `$ref`s to `#/components/schemas/Product` and `#/components/schemas/ValidationError`
 * declare const productRef: OasRef<'schema'>
 * declare const validationErrorRef: OasRef<'schema'>
 *
 * const toJsonResponse = (description: string, schema: OasRef<'schema'>) =>
 *   new OasResponse({
 *     summary: nothing,
 *     description: new Present(description),
 *     content: {
 *       'application/json': new OasMediaType({ mediaType: 'application/json', schema })
 *     }
 *   })
 *
 * const createProductOperation = new OasOperation({
 *   path: '/products',
 *   method: 'post',
 *   pathItem: undefined,
 *   summary: nothing,
 *   description: nothing,
 *   security: nothing,
 *   servers: nothing,
 *   requestBody: createProductRequest,
 *   responses: {
 *     '201': toJsonResponse('Product created successfully', productRef),
 *     '400': toJsonResponse('Invalid request data', validationErrorRef)
 *   }
 * });
 * ```
 */
export class OasRequestBody extends OasBase {
  oasType: 'requestBody' = 'requestBody'
  description: Maybe<string>
  content: Record<string, OasMediaType>
  required: boolean | undefined
  extensionFields: Readonly<Record<string, unknown>>
  constructor(fields: RequestBodyFields, context?: ParseContextType) {
    super(context)
    this.description = fields.description
    this.content = fields.content
    this.required = fields.required
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }

  isRef(): this is OasRef<'requestBody'> {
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

  resolve(): OasRequestBody {
    return this
  }

  resolveOnce(): OasRequestBody {
    return this
  }

  /**
   * The body schema for `mediaType`, an exact key lookup. Without
   * `mediaType`, the schema of the JSON media type that {@link toJsonContent}
   * picks: `application/json`, else the first JSON-like type such as
   * `application/json;v=1.0` or `application/vnd.api+json`, else `*\/*`
   * when its schema is an object, array, union, intersection or `$ref`.
   * `undefined` when there is no such media type or it has no schema.
   */
  toSchema(mediaType?: string): OasFlatSchema | OasRef<'schema'> | undefined {
    return toContentSchema(this.content, mediaType)
  }

  /** The media type this body is read from (JSON-like, or `*\/*`), and its schema. See {@link toJsonContent}. */
  toJsonContent(): JsonContent | undefined {
    return toJsonContent(this.content)
  }
}
