import { Maybe, nothing, Present } from '@/dsl/Nothing.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toOptionalSchemaV3 } from '../schema/toSchemasV3.ts'
import { toExamplesV3 } from '../example/toExamplesV3.ts'
import { OasMediaType } from '@/oas/mediaType/MediaType.ts'
import type { MediaTypeFields } from '@/oas/mediaType/MediaType.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { isRef } from '@/helpers/refFns.ts'
import { fromJsonPointer } from '@/types/JsonPointer.ts'
import { setOwn } from '@/helpers/ownKeys.ts'

/**
 * An OpenAPI 3.2 Media Type Object: the 3.0/3.1 fields plus the fields for
 * sequential and multipart array media types.
 */
export type MediaTypeObjectV32 = OpenAPIV3.MediaTypeObject & {
  itemSchema?: OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject
  prefixEncoding?: Record<string, unknown>[]
  itemEncoding?: Record<string, unknown>
}

/**
 * Arguments for transforming an OpenAPI v3 media type item into an OAS media type.
 */
export type ToMediaTypeItemV3Args = {
  /** The OpenAPI v3 media type object to transform */
  mediaTypeItem: MediaTypeObjectV32
  /** The media type string (e.g., 'application/json', 'text/plain') */
  mediaType: string
  /** The stack trail for tracing */
  stackTrail: StackTrail
  /** The parsing context for tracing and processing */
  context: ParseContextType
}

/**
 * Transforms an OpenAPI v3 media type object into an internal OAS media type representation.
 *
 * This function processes OpenAPI v3 MediaType objects, extracting schema definitions,
 * examples, encoding information, and specification extensions. It creates a structured
 * internal representation that can be used by the SKMTC pipeline for code generation
 * and validation.
 *
 * The transformation handles all standard OpenAPI v3 MediaType properties including
 * schema references, inline schemas, examples, encoding specifications, and custom
 * extension fields that begin with 'x-'.
 *
 * @param args - Transformation arguments
 * @param args.mediaTypeItem - The OpenAPI v3 media type object to process
 * @param args.mediaType - The media type identifier (MIME type)
 * @param args.context - Parsing context for tracing and error handling
 * @returns Structured OAS media type object for internal processing
 *
 * @example Transforming JSON media type
 * ```typescript
 * import { toMediaTypeItemV3 } from '@skmtc/core/oas/mediaType';
 *
 * const jsonMediaType = {
 *   schema: {
 *     type: 'object',
 *     properties: {
 *       name: { type: 'string' },
 *       email: { type: 'string', format: 'email' }
 *     }
 *   },
 *   example: {
 *     name: 'John Doe',
 *     email: 'john@example.com'
 *   }
 * };
 *
 * const result = toMediaTypeItemV3({
 *   mediaTypeItem: jsonMediaType,
 *   mediaType: 'application/json',
 *   context: parseContext
 * });
 *
 * console.log(result.mediaType); // 'application/json'
 * console.log(result.schema); // Processed schema object
 * ```
 *
 * @example Processing form data with encoding
 * ```typescript
 * const formMediaType = {
 *   schema: {
 *     type: 'object',
 *     properties: {
 *       file: { type: 'string', format: 'binary' },
 *       metadata: { type: 'string' }
 *     }
 *   },
 *   encoding: {
 *     file: {
 *       contentType: 'image/png',
 *       headers: {
 *         'X-Rate-Limit': {
 *           schema: { type: 'integer' }
 *         }
 *       }
 *     }
 *   }
 * };
 *
 * const result = toMediaTypeItemV3({
 *   mediaTypeItem: formMediaType,
 *   mediaType: 'multipart/form-data',
 *   context: parseContext
 * });
 *
 * console.log(result.encoding); // Processed encoding configuration
 * ```
 *
 * @example Handling multiple examples
 * ```typescript
 * const mediaTypeWithExamples = {
 *   schema: { type: 'string' },
 *   examples: {
 *     success: {
 *       summary: 'Successful response',
 *       value: 'Operation completed'
 *     },
 *     error: {
 *       summary: 'Error response',
 *       value: 'Operation failed'
 *     }
 *   }
 * };
 *
 * const result = toMediaTypeItemV3({
 *   mediaTypeItem: mediaTypeWithExamples,
 *   mediaType: 'text/plain',
 *   context: parseContext
 * });
 *
 * console.log(Object.keys(result.examples)); // ['success', 'error']
 * ```
 */
export const toMediaTypeItemV3 = ({
  mediaTypeItem,
  mediaType,
  stackTrail,
  context
}: ToMediaTypeItemV3Args): OasMediaType => {
  const {
    schema,
    itemSchema,
    example,
    examples,
    encoding,
    prefixEncoding,
    itemEncoding,
    ...skipped
  } = mediaTypeItem

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: mediaTypeItem,
    context,
    stackTrail,
    parentType: 'mediaType'
  })

  if (encoding !== undefined && (prefixEncoding !== undefined || itemEncoding !== undefined)) {
    context.logIssue({
      key: 'encoding',
      level: 'warning',
      message: `'encoding' must not be present together with 'prefixEncoding' or 'itemEncoding' in ${mediaType}`,
      parent: mediaTypeItem,
      stackTrail,
      type: 'UNEXPECTED_PROPERTY'
    })
  }

  const fields: MediaTypeFields = {
    mediaType,
    encoding,
    prefixEncoding,
    itemEncoding: Maybe.fromUndefined(itemEncoding),
    // The schema of a media type is a ref: the parser makes it a component, whatever its kind.
    schema: stackTrail.trace('schema', st => {
      const value = toOptionalSchemaV3({ schema, stackTrail: st, context })

      return schema === undefined || value === undefined
        ? nothing
        : new Present(context.extractMediaTypeSchema({ value, schema, stackTrail: st }))
    }),
    itemSchema: Maybe.fromUndefined(
      stackTrail.trace('itemSchema', st =>
        toOptionalSchemaV3({ schema: itemSchema, stackTrail: st, context })
      )
    ),
    // toExamplesV3 traces `examples` (or `example`) itself.
    examples: toExamplesV3({
      example,
      examples,
      holderName: mediaType,
      stackTrail,
      context
    }),
    extensionFields
  }

  return context.withStackTrail(stackTrail, () => new OasMediaType(fields, context))
}

/**
 * Arguments for transforming multiple OpenAPI v3 media type items.
 */
export type ToMediaTypeItemsV3Args = {
  /** Map of media type strings to MediaType objects or `components.mediaTypes` references */
  content: Record<string, MediaTypeObjectV32 | OpenAPIV3.ReferenceObject>
  /** The stack trail for tracing */
  stackTrail: StackTrail
  /** The parsing context for tracing and processing */
  context: ParseContextType
}

/**
 * Transforms multiple OpenAPI v3 media type objects into internal OAS representations.
 *
 * This function processes a complete content map from OpenAPI v3, transforming each
 * media type entry into its internal OAS representation. It's commonly used to process
 * the `content` property of request bodies, responses, and parameters that support
 * multiple media types.
 *
 * The function maintains the original media type keys while transforming the values
 * into structured OAS media type objects. Each transformation is traced for debugging
 * and error tracking purposes.
 *
 * @param args - Transformation arguments
 * @param args.content - Map of media types to OpenAPI MediaType objects
 * @param args.context - Parsing context for tracing and error handling
 * @returns Map of media type strings to processed OAS media type objects
 *
 * @example Processing multiple content types
 * ```typescript
 * import { toMediaTypeItemsV3 } from '@skmtc/core/oas/mediaType';
 *
 * const content = {
 *   'application/json': {
 *     schema: {
 *       type: 'object',
 *       properties: { message: { type: 'string' } }
 *     }
 *   },
 *   'application/xml': {
 *     schema: {
 *       type: 'string'
 *     }
 *   },
 *   'text/plain': {
 *     schema: {
 *       type: 'string'
 *     },
 *     example: 'Plain text response'
 *   }
 * };
 *
 * const result = toMediaTypeItemsV3({
 *   content,
 *   context: parseContext
 * });
 *
 * console.log(Object.keys(result)); // ['application/json', 'application/xml', 'text/plain']
 * console.log(result['application/json'].mediaType); // 'application/json'
 * ```
 *
 * @example Processing request body content types
 * ```typescript
 * const requestBodyContent = {
 *   'application/json': {
 *     schema: { $ref: '#/components/schemas/CreateUserRequest' }
 *   },
 *   'application/x-www-form-urlencoded': {
 *     schema: {
 *       type: 'object',
 *       properties: {
 *         name: { type: 'string' },
 *         email: { type: 'string' }
 *       }
 *     },
 *     encoding: {
 *       email: {
 *         style: 'form',
 *         explode: false
 *       }
 *     }
 *   }
 * };
 *
 * const processed = toMediaTypeItemsV3({
 *   content: requestBodyContent,
 *   context: parseContext
 * });
 *
 * // Each media type is processed with its specific configuration
 * console.log(processed['application/json'].schema); // Reference object
 * console.log(processed['application/x-www-form-urlencoded'].encoding); // Form encoding config
 * ```
 */
export const toMediaTypeItemsV3 = ({
  content,
  stackTrail,
  context
}: ToMediaTypeItemsV3Args): Record<string, OasMediaType> => {
  const output: Record<string, OasMediaType> = {}
  const entries = Object.entries(content)

  for (const [mediaType, value] of entries) {
    // A `$ref` is replaced by the Media Type Object it names, so a
    // referenced media type parses exactly like an inline one.
    const mediaTypeItem = isRef(value) ? toComponentMediaType({ $ref: value.$ref, context }) : value

    if (mediaTypeItem === undefined) {
      context.logIssue({
        key: mediaType,
        level: 'error',
        message: `Reference ${JSON.stringify(value)} does not resolve to an entry in components.mediaTypes; dropping '${mediaType}'`,
        parent: value,
        stackTrail,
        type: 'INVALID_DEPENDENCY_REF'
      })

      continue
    }

    const parsed = stackTrail.trace(mediaType, st =>
      toMediaTypeItemV3({ mediaTypeItem, mediaType, stackTrail: st, context })
    )
    setOwn(output, mediaType, parsed)
  }

  return output
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isMediaTypeObject = (value: unknown): value is MediaTypeObjectV32 =>
  isRecord(value) && !isRef(value)

type ToComponentMediaTypeArgs = {
  $ref: string
  context: ParseContextType
  /** Entry names already followed on this chain of references */
  visited?: ReadonlySet<string>
}

/**
 * The Media Type Object a `$ref` names in `components.mediaTypes`, read off
 * the raw document. An entry that is itself a `$ref` is followed. `undefined`
 * when a `$ref` on the chain points elsewhere or names a missing entry, or
 * when the chain is a cycle.
 */
const toComponentMediaType = ({
  $ref,
  context,
  visited = new Set()
}: ToComponentMediaTypeArgs): MediaTypeObjectV32 | undefined => {
  const segments = $ref.startsWith('#') ? fromJsonPointer($ref) : undefined

  if (segments?.length !== 3 || segments[0] !== 'components' || segments[1] !== 'mediaTypes') {
    return undefined
  }

  const [, , name] = segments

  if (visited.has(name)) {
    return undefined
  }

  const { components } = context.documentObject
  const mediaTypes = isRecord(components) ? components.mediaTypes : undefined

  if (!isRecord(mediaTypes) || !Object.hasOwn(mediaTypes, name)) {
    return undefined
  }

  const mediaTypeItem = mediaTypes[name]

  if (isRef(mediaTypeItem)) {
    return toComponentMediaType({
      $ref: mediaTypeItem.$ref,
      context,
      visited: new Set([...visited, name])
    })
  }

  return isMediaTypeObject(mediaTypeItem) ? mediaTypeItem : undefined
}

/**
 * Arguments for optionally transforming OpenAPI v3 media type items.
 */
export type ToOptionalMediaTypeItemsV3Args = {
  /** Optional map of media type strings to MediaType objects or `components.mediaTypes` references */
  content: Record<string, MediaTypeObjectV32 | OpenAPIV3.ReferenceObject> | undefined
  /** The stack trail for tracing */
  stackTrail: StackTrail
  /** The parsing context for tracing and processing */
  context: ParseContextType
}

/**
 * Optionally transforms OpenAPI v3 media type objects when content is provided.
 *
 * This function provides a safe way to process media type content that may or may not
 * be present in the OpenAPI specification. It handles the common pattern where content
 * properties are optional in OpenAPI objects (like responses without bodies or
 * operations without request bodies).
 *
 * When content is undefined, the function returns undefined without processing.
 * When content is provided, it delegates to `toMediaTypeItemsV3` for full processing.
 *
 * @param args - Transformation arguments
 * @param args.content - Optional map of media types to OpenAPI MediaType objects
 * @param args.context - Parsing context for tracing and error handling
 * @returns Map of processed media types if content exists, undefined otherwise
 *
 * @example Handling optional response content
 * ```typescript
 * import { toOptionalMediaTypeItemsV3 } from '@skmtc/core/oas/mediaType';
 *
 * // Response with content
 * const responseWithContent = {
 *   description: 'Successful response',
 *   content: {
 *     'application/json': {
 *       schema: { type: 'object' }
 *     }
 *   }
 * };
 *
 * const withContent = toOptionalMediaTypeItemsV3({
 *   content: responseWithContent.content,
 *   context: parseContext
 * });
 * console.log(withContent); // { 'application/json': OasMediaType }
 *
 * // Response without content (like 204 No Content)
 * const responseNoContent = {
 *   description: 'No content response'
 * };
 *
 * const noContent = toOptionalMediaTypeItemsV3({
 *   content: responseNoContent.content, // undefined
 *   context: parseContext
 * });
 * console.log(noContent); // undefined
 * ```
 *
 * @example Processing operations with optional request bodies
 * ```typescript
 * function processOperation(operation: OpenAPIV3.OperationObject) {
 *   const requestBodyContent = toOptionalMediaTypeItemsV3({
 *     content: operation.requestBody?.content,
 *     context: parseContext
 *   });
 *
 *   if (requestBodyContent) {
 *     console.log('Operation has request body with media types:');
 *     console.log(Object.keys(requestBodyContent));
 *   } else {
 *     console.log('Operation has no request body');
 *   }
 * }
 * ```
 *
 * @example Safe processing in response handlers
 * ```typescript
 * class ResponseProcessor {
 *   processResponse(response: OpenAPIV3.ResponseObject) {
 *     const mediaTypes = toOptionalMediaTypeItemsV3({
 *       content: response.content,
 *       context: this.context
 *     });
 *
 *     // Safe to check without worrying about undefined content
 *     const hasJsonResponse = mediaTypes && 'application/json' in mediaTypes;
 *
 *     if (hasJsonResponse) {
 *       const jsonMediaType = mediaTypes['application/json'];
 *       return this.generateJsonResponseHandler(jsonMediaType);
 *     }
 *
 *     return this.generateEmptyResponseHandler();
 *   }
 * }
 * ```
 */
export const toOptionalMediaTypeItemsV3 = ({
  content,
  stackTrail,
  context
}: ToOptionalMediaTypeItemsV3Args): Record<string, OasMediaType> | undefined => {
  if (!content) {
    return
  }

  return toMediaTypeItemsV3({ content, stackTrail, context })
}
