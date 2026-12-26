import { nothing, type Nothing } from '@/dsl/Nothing.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasHeader } from '../header/Header.ts'
import type { OasLink } from '../link/Link.ts'
import type { OasMediaType } from '../mediaType/MediaType.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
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
 * import { OasResponse, OasMediaType, OasObject, OasString, Present } from '@skmtc/core';
 *
 * const successResponse = new OasResponse({
 *   ...OasResponse.filler,
 *   description: new Present('User retrieved successfully'),
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         properties: {
 *           id: new OasString(OasString.filler),
 *           name: new OasString(OasString.filler),
 *           email: new OasString({ ...OasString.filler, format: new Present('email') })
 *         }
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example Response with custom headers
 * ```typescript
 * const paginatedResponse = new OasResponse({
 *   ...OasResponse.filler,
 *   description: new Present('Paginated list of items'),
 *   headers: {
 *     'X-Total-Count': new OasHeader({
 *       ...OasHeader.filler,
 *       description: new Present('Total number of items'),
 *       schema: new OasInteger({ ...OasInteger.filler, minimum: new Present(0) })
 *     }),
 *     'X-Page-Number': new OasHeader({
 *       ...OasHeader.filler,
 *       description: new Present('Current page number'),
 *       schema: new OasInteger({ ...OasInteger.filler, minimum: new Present(1) })
 *     }),
 *     'Link': new OasHeader({
 *       ...OasHeader.filler,
 *       description: new Present('Pagination links'),
 *       schema: new OasString(OasString.filler)
 *     })
 *   },
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasArray({
 *         ...OasArray.filler,
 *         items: new OasRef({ $ref: '#/components/schemas/Item' })
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example Multiple content types
 * ```typescript
 * const multiFormatResponse = new OasResponse({
 *   ...OasResponse.filler,
 *   description: new Present('User data in multiple formats'),
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasRef({ $ref: '#/components/schemas/User' })
 *     }),
 *     'application/xml': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         // XML-specific schema definition
 *         properties: {
 *           user: new OasRef({ $ref: '#/components/schemas/User' })
 *         }
 *       })
 *     }),
 *     'text/csv': new OasMediaType({
 *       schema: new OasString({
 *         ...OasString.filler,
 *         description: new Present('User data in CSV format')
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example Error responses
 * ```typescript
 * const errorResponse = new OasResponse({
 *   ...OasResponse.filler,
 *   description: new Present('Validation error occurred'),
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         properties: {
 *           error: new OasString({ ...OasString.filler, description: new Present('Error message') }),
 *           code: new OasString({ ...OasString.filler, description: new Present('Error code') }),
 *           details: new OasArray({
 *             ...OasArray.filler,
 *             items: new OasObject({
 *               ...OasObject.filler,
 *               properties: {
 *                 field: new OasString(OasString.filler),
 *                 message: new OasString(OasString.filler)
 *               }
 *             })
 *           })
 *         },
 *         required: ['error', 'code']
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example File download response
 * ```typescript
 * const fileDownloadResponse = new OasResponse({
 *   ...OasResponse.filler,
 *   description: new Present('File download'),
 *   headers: {
 *     'Content-Disposition': new OasHeader({
 *       ...OasHeader.filler,
 *       description: new Present('Attachment filename'),
 *       schema: new OasString({ ...OasString.filler, example: new Present('attachment; filename="report.pdf"') })
 *     }),
 *     'Content-Length': new OasHeader({
 *       ...OasHeader.filler,
 *       description: new Present('File size in bytes'),
 *       schema: new OasInteger({ ...OasInteger.filler, minimum: new Present(0) })
 *     })
 *   },
 *   content: {
 *     'application/pdf': new OasMediaType({
 *       schema: new OasString({
 *         ...OasString.filler,
 *         format: new Present('binary'),
 *         description: new Present('PDF file content')
 *       })
 *     }),
 *     'application/octet-stream': new OasMediaType({
 *       schema: new OasString({
 *         ...OasString.filler,
 *         format: new Present('binary'),
 *         description: new Present('Generic binary content')
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example No content response
 * ```typescript
 * const noContentResponse = new OasResponse({
 *   ...OasResponse.filler,
 *   description: new Present('Operation completed successfully, no content returned')
 *   // No content or headers - represents HTTP 204 No Content
 * });
 * ```
 *
 * @example Using in operation definitions
 * ```typescript
 * const getUserOperation = new OasOperation({
 *   ...OasOperation.filler,
 *   path: '/users/{id}',
 *   method: 'get',
 *   responses: {
 *     '200': successResponse,
 *     '404': new OasResponse({
 *       ...OasResponse.filler,
 *       description: new Present('User not found'),
 *       content: {
 *         'application/json': new OasMediaType({
 *           schema: new OasObject({
 *             ...OasObject.filler,
 *             properties: {
 *               error: new OasString({ ...OasString.filler, example: new Present('User not found') }),
 *               code: new OasString({ ...OasString.filler, example: new Present('USER_NOT_FOUND') })
 *             }
 *           })
 *         })
 *       }
 *     }),
 *     '500': new OasRef({ $ref: '#/components/responses/InternalServerError' })
 *   }
 * });
 * ```
 */
export class OasResponse extends OasBase {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<Record<'summary' | 'description', Nothing>> = Object.freeze({
    summary: nothing,
    description: nothing
  })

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
   * `undefined` when there is no such media type or it has no schema.
   */
  toSchema(mediaType?: string): OasFlatSchema | OasRef<'schema'> | undefined {
    return toContentSchema(this.content, mediaType)
  }

  /** The media type this response is read from (JSON-like, or `*\/*`), and its schema. See {@link toJsonContent}. */
  toJsonContent(): JsonContent | undefined {
    return toJsonContent(this.content)
  }
}
