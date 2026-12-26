import { nothing, type Nothing } from '@/dsl/Nothing.ts'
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
 *
 * const createUserRequest = new OasRequestBody({
 *   ...OasRequestBody.filler,
 *   description: new Present('User data for creating a new user account'),
 *   required: true,
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         properties: {
 *           name: new OasString({
 *             ...OasString.filler,
 *             description: new Present('Full name'),
 *             minLength: new Present(1),
 *             maxLength: new Present(100)
 *           }),
 *           email: new OasString({
 *             ...OasString.filler,
 *             format: new Present('email'),
 *             description: new Present('Email address')
 *           }),
 *           password: new OasString({
 *             ...OasString.filler,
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
 *   ...OasRequestBody.filler,
 *   description: new Present('Product data in multiple formats'),
 *   required: true,
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasRef({ $ref: '#/components/schemas/Product' })
 *     }),
 *     'application/xml': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         properties: {
 *           product: new OasRef({ $ref: '#/components/schemas/Product' })
 *         }
 *       })
 *     }),
 *     'application/x-www-form-urlencoded': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         properties: {
 *           name: new OasString(OasString.filler),
 *           price: new OasNumber({ ...OasNumber.filler, format: new Present('double') }),
 *           category_id: new OasInteger(OasInteger.filler)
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
 *   ...OasRequestBody.filler,
 *   description: new Present('File upload with metadata'),
 *   required: true,
 *   content: {
 *     'multipart/form-data': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         properties: {
 *           file: new OasString({
 *             ...OasString.filler,
 *             format: new Present('binary'),
 *             description: new Present('The file to upload')
 *           }),
 *           filename: new OasString({
 *             ...OasString.filler,
 *             description: new Present('Original filename')
 *           }),
 *           description: new OasString({
 *             ...OasString.filler,
 *             description: new Present('File description'),
 *             required: false
 *           }),
 *           tags: new OasArray({
 *             ...OasArray.filler,
 *             items: new OasString(OasString.filler),
 *             description: new Present('File tags')
 *           })
 *         },
 *         required: ['file', 'filename']
 *       })
 *     }),
 *     'application/octet-stream': new OasMediaType({
 *       schema: new OasString({
 *         ...OasString.filler,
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
 *   ...OasRequestBody.filler,
 *   description: new Present('Partial user data for updates (all fields optional)'),
 *   required: false, // Request body itself is optional
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         properties: {
 *           name: new OasString({ ...OasString.filler, description: new Present('Updated name') }),
 *           email: new OasString({
 *             ...OasString.filler,
 *             format: new Present('email'),
 *             description: new Present('Updated email')
 *           }),
 *           bio: new OasString({ ...OasString.filler, description: new Present('User biography') }),
 *           preferences: new OasObject({
 *             ...OasObject.filler,
 *             properties: {
 *               notifications: new OasBoolean(OasBoolean.filler),
 *               theme: new OasString({ ...OasString.filler, enum: ['light', 'dark'] })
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
 *   ...OasRequestBody.filler,
 *   description: new Present('Complete order with items and shipping'),
 *   required: true,
 *   content: {
 *     'application/json': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         properties: {
 *           customer: new OasObject({
 *             ...OasObject.filler,
 *             properties: {
 *               id: new OasString(OasString.filler),
 *               email: new OasString({ ...OasString.filler, format: new Present('email') })
 *             },
 *             required: ['id']
 *           }),
 *           items: new OasArray({
 *             ...OasArray.filler,
 *             items: new OasObject({
 *               ...OasObject.filler,
 *               properties: {
 *                 productId: new OasString(OasString.filler),
 *                 quantity: new OasInteger({ ...OasInteger.filler, minimum: new Present(1) }),
 *                 customizations: new OasArray({
 *                   ...OasArray.filler,
 *                   items: new OasString(OasString.filler)
 *                 })
 *               },
 *               required: ['productId', 'quantity']
 *             }),
 *             minItems: new Present(1)
 *           }),
 *           shipping: new OasObject({
 *             ...OasObject.filler,
 *             properties: {
 *               address: new OasRef({ $ref: '#/components/schemas/Address' }),
 *               method: new OasString({ ...OasString.filler, enum: ['standard', 'express', 'overnight'] }),
 *               instructions: new OasString(OasString.filler)
 *             },
 *             required: ['address', 'method']
 *           }),
 *           couponCode: new OasString({ ...OasString.filler, description: new Present('Optional discount code') })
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
 *   ...OasRequestBody.filler,
 *   description: new Present('User registration form data'),
 *   required: true,
 *   content: {
 *     'application/x-www-form-urlencoded': new OasMediaType({
 *       schema: new OasObject({
 *         ...OasObject.filler,
 *         properties: {
 *           username: new OasString({
 *             ...OasString.filler,
 *             pattern: new Present('^[a-zA-Z0-9_]{3,20}$'),
 *             description: new Present('Alphanumeric username, 3-20 characters')
 *           }),
 *           email: new OasString({
 *             ...OasString.filler,
 *             format: new Present('email'),
 *             description: new Present('Valid email address')
 *           }),
 *           password: new OasString({
 *             ...OasString.filler,
 *             minLength: new Present(8),
 *             description: new Present('Password, minimum 8 characters')
 *           }),
 *           confirmPassword: new OasString({
 *             ...OasString.filler,
 *             description: new Present('Password confirmation')
 *           }),
 *           agreeToTerms: new OasBoolean({
 *             ...OasBoolean.filler,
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
 *   ...OasOperation.filler,
 *   path: '/products',
 *   method: 'post',
 *   requestBody: createUserRequest,
 *   responses: {
 *     '201': new OasResponse({
 *       ...OasResponse.filler,
 *       description: new Present('Product created successfully'),
 *       content: {
 *         'application/json': new OasMediaType({
 *           schema: new OasRef({ $ref: '#/components/schemas/Product' })
 *         })
 *       }
 *     }),
 *     '400': new OasResponse({
 *       ...OasResponse.filler,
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
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<Record<'description', Nothing>> = Object.freeze({
    description: nothing
  })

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
