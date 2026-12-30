import { emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasHeader } from '../header/Header.ts'
import type { OasLink } from '../link/Link.ts'
import type { OasMediaType } from '../mediaType/MediaType.ts'
import type { OasRef } from '../ref/Ref.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toJsonContent } from '@/oas/mediaType/jsonMediaType.ts'
import { toContentSchema } from '@/oas/mediaType/toContentSchema.ts'
import type { JsonContent } from '@/oas/mediaType/jsonMediaType.ts'

/**
 * Constructor fields for {@link OasResponse}.
 */
export type ResponseFields = {
  /** A short summary of the response (OpenAPI 3.2) */
  summary: Maybe<string>
  /** A description of the response */
  description: Maybe<string>
  /** Response headers that can be sent */
  headers?: Readonly<Record<string, OasHeader | OasRef<'header'>>> | undefined
  /** Design-time links from this response to other operations */
  links?: Readonly<Record<string, OasLink | OasRef<'link'>>> | undefined
  /** Response content for different media types */
  content?: Readonly<Record<string, OasMediaType>> | undefined
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents a Response Object in the OpenAPI Specification.
 *
 * The `OasResponse` class encapsulates the definition of a single HTTP response,
 * including its description, headers, and content for different media types.
 * Responses describe the possible outcomes of API operations and can include
 * both successful and error scenarios.
 *
 * This class provides comprehensive support for response definitions with typed
 * content, custom headers, and multiple media type representations.
 *
 * ## Key Features
 *
 * - **Content Types**: Support for multiple media types (JSON, XML, HTML, etc.)
 * - **Header Definitions**: Custom response headers with validation
 * - **Schema Integration**: Typed response bodies through schema definitions
 * - **Reference Support**: Can reference reusable response components
 * - **Documentation**: Rich description support for API documentation
 * - **JSON Schema**: Converts to standard JSON Schema format for validation
 *
 * @example Basic JSON response
 * ```typescript
 * import { OasResponse, OasMediaType, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // The parser makes an object schema a component schema, and the media
 * // type has a `$ref` to it: here `#/components/schemas/User`.
 * declare const userRef: OasRef<'schema'>
 *
 * const successResponse = new OasResponse({
 *   summary: nothing,
 *   description: new Present('User retrieved successfully'),
 *   content: {
 *     'application/json': new OasMediaType({ itemSchema: nothing, itemEncoding: nothing, mediaType: 'application/json', schema: new Present(userRef) })
 *   }
 * });
 * ```
 *
 * @example Response with custom headers
 * ```typescript
 * import { OasArray, OasHeader, OasInteger, OasMediaType, OasResponse, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // A `$ref` to `#/components/schemas/Item`
 * declare const itemRef: OasRef<'schema'>
 *
 * const toCountHeader = (description: string, minimum: number) =>
 *   new OasHeader({
 *     description: new Present(description),
 *     schema: new Present(new OasInteger({
 *       title: nothing,
 *       description: nothing,
 *       format: nothing,
 *       default: nothing,
 *       enums: nothing,
 *       example: nothing,
 *       multipleOf: nothing,
 *       maximum: nothing,
 *       minimum: new Present(minimum)
 *     }))
 *   })
 *
 * const paginatedResponse = new OasResponse({
 *   summary: nothing,
 *   description: new Present('Paginated list of items'),
 *   headers: {
 *     'X-Total-Count': toCountHeader('Total number of items', 0),
 *     'X-Page-Number': toCountHeader('Current page number', 1)
 *   },
 *   content: {
 *     'application/json': new OasMediaType({
 *       itemSchema: nothing,
 *       itemEncoding: nothing,
 *       mediaType: 'application/json',
 *       schema: new Present(new OasArray({
 *         items: itemRef,
 *         title: nothing,
 *         description: nothing,
 *         example: nothing,
 *         maxItems: nothing,
 *         minItems: nothing,
 *         enums: nothing,
 *         defaultValue: nothing
 *       }))
 *     })
 *   }
 * });
 * ```
 *
 * @example Multiple content types
 * ```typescript
 * import { OasResponse, OasMediaType, OasString, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // A `$ref` to `#/components/schemas/User`
 * declare const userRef: OasRef<'schema'>
 *
 * const multiFormatResponse = new OasResponse({
 *   summary: nothing,
 *   description: new Present('User data in multiple formats'),
 *   content: {
 *     'application/json': new OasMediaType({ itemSchema: nothing, itemEncoding: nothing, mediaType: 'application/json', schema: new Present(userRef) }),
 *     'application/xml': new OasMediaType({ itemSchema: nothing, itemEncoding: nothing, mediaType: 'application/xml', schema: new Present(userRef) }),
 *     'text/csv': new OasMediaType({
 *       itemSchema: nothing,
 *       itemEncoding: nothing,
 *       mediaType: 'text/csv',
 *       schema: new Present(new OasString({
 *         title: nothing,
 *         description: new Present('User data in CSV format'),
 *         format: nothing,
 *         default: nothing,
 *         pattern: nothing,
 *         enums: nothing,
 *         maxLength: nothing,
 *         minLength: nothing,
 *         example: nothing
 *       }))
 *     })
 *   }
 * });
 * ```
 *
 * @example No content response
 * ```typescript
 * import { OasResponse, Present, nothing } from '@skmtc/core';
 *
 * const noContentResponse = new OasResponse({
 *   summary: nothing,
 *   description: new Present('Operation completed successfully, no content returned')
 *   // No content or headers - represents HTTP 204 No Content
 * });
 * ```
 *
 * @example Using in operation definitions
 * ```typescript
 * import { OasMediaType, OasOperation, OasResponse, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * declare const successResponse: OasResponse
 * // A `$ref` to `#/components/schemas/Error`
 * declare const errorRef: OasRef<'schema'>
 * // A `$ref` to `#/components/responses/InternalServerError`
 * declare const internalServerErrorRef: OasRef<'response'>
 *
 * const getUserOperation = new OasOperation({
 *   operationId: nothing,
 *   externalDocs: nothing,
 *   path: '/users/{id}',
 *   method: 'get',
 *   pathItem: nothing,
 *   summary: nothing,
 *   description: nothing,
 *   requestBody: nothing,
 *   security: nothing,
 *   servers: nothing,
 *   responses: {
 *     '200': successResponse,
 *     '404': new OasResponse({
 *       summary: nothing,
 *       description: new Present('User not found'),
 *       content: {
 *         'application/json': new OasMediaType({ itemSchema: nothing, itemEncoding: nothing, mediaType: 'application/json', schema: new Present(errorRef) })
 *       }
 *     }),
 *     '500': internalServerErrorRef
 *   }
 * });
 * ```
 */
export class OasResponse extends OasBase {
  oasType: 'response' = 'response'
  summary: Maybe<string>
  description: Maybe<string>
  headers: Readonly<Record<string, OasHeader | OasRef<'header'>>>
  links: Readonly<Record<string, OasLink | OasRef<'link'>>>
  content: Readonly<Record<string, OasMediaType>>
  extensionFields: Readonly<Record<string, unknown>>
  constructor(fields: ResponseFields, context?: ParseContextType) {
    super(context)
    this.summary = fields.summary
    this.description = fields.description
    this.headers = fields.headers ?? emptyRecord
    this.links = fields.links ?? emptyRecord
    this.content = fields.content ?? emptyRecord
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }

  isRef(): this is OasRef<'response'> {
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

  resolve(): OasResponse {
    return this
  }

  resolveOnce(): OasResponse {
    return this
  }

  /**
   * The body schema for `mediaType`, an exact key lookup. Without
   * `mediaType`, the schema of the JSON media type that {@link toJsonContent}
   * picks: `application/json`, else the first JSON-like type such as
   * `application/json;v=1.0` or `application/vnd.api+json`, else `*\/*`
   * when its schema is an object, array, union, intersection or `$ref`.
   * `nothing` when there is no such media type or it has no schema.
   */
  toSchema(mediaType?: string): Maybe<OasRef<'schema'>> {
    return toContentSchema(this.content, mediaType)
  }

  /**
   * The media type this response is read from (JSON-like, or `*\/*`), and its
   * schema. `nothing` when it has no such media type. See {@link toJsonContent}.
   */
  toJsonContent(): Maybe<JsonContent> {
    return toJsonContent(this.content)
  }
}
