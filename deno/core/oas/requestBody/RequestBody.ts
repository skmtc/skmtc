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
 * import { OasRequestBody, OasMediaType, OasObject, OasString, Present } from '@skmtc/core';
 * import { fillers } from '@skmtc/core/testing';
 *
 * const createUserRequest = new OasRequestBody({
 *   ...fillers.OasRequestBody,
 *   description: new Present('User data for creating a new user account'),
 *   required: true,
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasObject({
 *         ...fillers.OasObject,
 *         properties: {
 *           name: new OasString({
 *             ...fillers.OasString,
 *             description: new Present('Full name'),
 *             minLength: new Present(1),
 *             maxLength: new Present(100)
 *           }),
 *           email: new OasString({
 *             ...fillers.OasString,
 *             format: new Present('email'),
 *             description: new Present('Email address')
 *           }),
 *           password: new OasString({
 *             ...fillers.OasString,
 *             minLength: new Present(8),
 *             description: new Present('Account password')
 *           })
 *         },
 *         required: ['name', 'email', 'password']
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example Multiple content types
 * ```typescript
 * const multiFormatRequest = new OasRequestBody({
 *   ...fillers.OasRequestBody,
 *   description: new Present('Product data in multiple formats'),
 *   required: true,
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasRef({ $ref: '#/components/schemas/Product' })
 *     }),
 *     'application/xml': new OasMediaType({
 *       schema: new OasObject({
 *         ...fillers.OasObject,
 *         properties: {
 *           product: new OasRef({ $ref: '#/components/schemas/Product' })
 *         }
 *       })
 *     }),
 *     'application/x-www-form-urlencoded': new OasMediaType({
 *       schema: new OasObject({
 *         ...fillers.OasObject,
 *         properties: {
 *           name: new OasString(fillers.OasString),
 *           price: new OasNumber({ ...fillers.OasNumber, format: new Present('double') }),
 *           category_id: new OasInteger(fillers.OasInteger)
 *         }
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example File upload request body
 * ```typescript
 * const fileUploadRequest = new OasRequestBody({
 *   ...fillers.OasRequestBody,
 *   description: new Present('File upload with metadata'),
 *   required: true,
 *   content: {
 *     'multipart/form-data': new OasMediaType({
 *       schema: new OasObject({
 *         ...fillers.OasObject,
 *         properties: {
 *           file: new OasString({
 *             ...fillers.OasString,
 *             format: new Present('binary'),
 *             description: new Present('The file to upload')
 *           }),
 *           filename: new OasString({
 *             ...fillers.OasString,
 *             description: new Present('Original filename')
 *           }),
 *           description: new OasString({
 *             ...fillers.OasString,
 *             description: new Present('File description'),
 *             required: false
 *           }),
 *           tags: new OasArray({
 *             ...fillers.OasArray,
 *             items: new OasString(fillers.OasString),
 *             description: new Present('File tags')
 *           })
 *         },
 *         required: ['file', 'filename']
 *       })
 *     }),
 *     'application/octet-stream': new OasMediaType({
 *       schema: new OasString({
 *         ...fillers.OasString,
 *         format: new Present('binary'),
 *         description: new Present('Raw binary file content')
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example Optional request body for updates
 * ```typescript
 * const updateUserRequest = new OasRequestBody({
 *   ...fillers.OasRequestBody,
 *   description: new Present('Partial user data for updates (all fields optional)'),
 *   required: false, // Request body itself is optional
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasObject({
 *         ...fillers.OasObject,
 *         properties: {
 *           name: new OasString({ ...fillers.OasString, description: new Present('Updated name') }),
 *           email: new OasString({
 *             ...fillers.OasString,
 *             format: new Present('email'),
 *             description: new Present('Updated email')
 *           }),
 *           bio: new OasString({ ...fillers.OasString, description: new Present('User biography') }),
 *           preferences: new OasObject({
 *             ...fillers.OasObject,
 *             properties: {
 *               notifications: new OasBoolean(fillers.OasBoolean),
 *               theme: new OasString({ ...fillers.OasString, enum: ['light', 'dark'] })
 *             }
 *           })
 *         }
 *         // No required fields - all updates are optional
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example Complex nested data structures
 * ```typescript
 * const orderRequest = new OasRequestBody({
 *   ...fillers.OasRequestBody,
 *   description: new Present('Complete order with items and shipping'),
 *   required: true,
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasObject({
 *         ...fillers.OasObject,
 *         properties: {
 *           customer: new OasObject({
 *             ...fillers.OasObject,
 *             properties: {
 *               id: new OasString(fillers.OasString),
 *               email: new OasString({ ...fillers.OasString, format: new Present('email') })
 *             },
 *             required: ['id']
 *           }),
 *           items: new OasArray({
 *             ...fillers.OasArray,
 *             items: new OasObject({
 *               ...fillers.OasObject,
 *               properties: {
 *                 productId: new OasString(fillers.OasString),
 *                 quantity: new OasInteger({ ...fillers.OasInteger, minimum: new Present(1) }),
 *                 customizations: new OasArray({
 *                   ...fillers.OasArray,
 *                   items: new OasString(fillers.OasString)
 *                 })
 *               },
 *               required: ['productId', 'quantity']
 *             }),
 *             minItems: new Present(1)
 *           }),
 *           shipping: new OasObject({
 *             ...fillers.OasObject,
 *             properties: {
 *               address: new OasRef({ $ref: '#/components/schemas/Address' }),
 *               method: new OasString({ ...fillers.OasString, enum: ['standard', 'express', 'overnight'] }),
 *               instructions: new OasString(fillers.OasString)
 *             },
 *             required: ['address', 'method']
 *           }),
 *           couponCode: new OasString({ ...fillers.OasString, description: new Present('Optional discount code') })
 *         },
 *         required: ['customer', 'items', 'shipping']
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example Form data with validation
 * ```typescript
 * const registrationForm = new OasRequestBody({
 *   ...fillers.OasRequestBody,
 *   description: new Present('User registration form data'),
 *   required: true,
 *   content: {
 *     'application/x-www-form-urlencoded': new OasMediaType({
 *       schema: new OasObject({
 *         ...fillers.OasObject,
 *         properties: {
 *           username: new OasString({
 *             ...fillers.OasString,
 *             pattern: new Present('^[a-zA-Z0-9_]{3,20}$'),
 *             description: new Present('Alphanumeric username, 3-20 characters')
 *           }),
 *           email: new OasString({
 *             ...fillers.OasString,
 *             format: new Present('email'),
 *             description: new Present('Valid email address')
 *           }),
 *           password: new OasString({
 *             ...fillers.OasString,
 *             minLength: new Present(8),
 *             description: new Present('Password, minimum 8 characters')
 *           }),
 *           confirmPassword: new OasString({
 *             ...fillers.OasString,
 *             description: new Present('Password confirmation')
 *           }),
 *           agreeToTerms: new OasBoolean({
 *             ...fillers.OasBoolean,
 *             enum: [true],
 *             description: new Present('Must accept terms of service')
 *           })
 *         },
 *         required: ['username', 'email', 'password', 'confirmPassword', 'agreeToTerms']
 *       })
 *     })
 *   }
 * });
 * ```
 *
 * @example Using in operation definitions
 * ```typescript
 * const createProductOperation = new OasOperation({
 *   ...fillers.OasOperation,
 *   path: '/products',
 *   method: 'post',
 *   requestBody: createUserRequest,
 *   responses: {
 *     '201': new OasResponse({
 *       ...fillers.OasResponse,
 *       description: new Present('Product created successfully'),
 *       content: {
 *         'application/json': new OasMediaType({
 *           schema: new OasRef({ $ref: '#/components/schemas/Product' })
 *         })
 *       }
 *     }),
 *     '400': new OasResponse({
 *       ...fillers.OasResponse,
 *       description: new Present('Invalid request data'),
 *       content: {
 *         'application/json': new OasMediaType({
 *           schema: new OasRef({ $ref: '#/components/schemas/ValidationError' })
 *         })
 *       }
 *     })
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
