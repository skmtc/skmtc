import { nothing } from '@/dsl/Nothing.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasRef } from '../ref/Ref.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasVoid}.
 */
export type VoidFields = {
  /** A short summary of the void schema */
  title: Maybe<string>
  /** A description of what the void represents */
  description: Maybe<string>
}

/**
 * Represents a void (empty) schema in the OpenAPI Specification.
 *
 * The `OasVoid` class represents the absence of a value or content, commonly used
 * in scenarios where operations don't return any content (like HTTP 204 No Content
 * responses), optional properties that might not be present, or fallback cases
 * in schema processing where no specific type is defined.
 *
 * This class serves as a type-safe representation of "nothing" in the OpenAPI
 * type system, enabling proper handling of void responses and empty schemas
 * throughout the SKMTC pipeline.
 *
 * ## Key Features
 *
 * - **Empty Content Representation**: Models operations that return no content
 * - **Type Safety**: Provides a concrete type for void/empty scenarios
 * - **Schema Processing**: Handles missing or undefined schema definitions
 * - **Factory Pattern**: Convenient `empty()` static method for common usage
 * - **Pipeline Integration**: Works seamlessly with the SKMTC processing pipeline
 *
 * @example Basic void schema for empty responses
 * ```typescript
 * import { OasVoid, Present } from '@skmtc/core';
 *
 * const emptyResponse = new OasVoid({
 *   title: new Present('No Content'),
 *   description: new Present('Operation completed successfully with no response body')
 * });
 *
 * // Used for HTTP 204 No Content responses
 * ```
 *
 * @example Using the empty factory method
 * ```typescript
 * import { OasVoid } from '@skmtc/core';
 *
 * const voidSchema = OasVoid.empty();
 *
 * // Equivalent to new OasVoid({ title: nothing, description: nothing })
 * // Commonly used as a fallback or placeholder
 * ```
 *
 * @example In operation responses
 * ```typescript
 * import { OasOperation, OasResponse, Present, nothing } from '@skmtc/core';
 *
 * const deleteOperation = new OasOperation({
 *   operationId: nothing,
 *   externalDocs: nothing,
 *   path: '/users/{id}',
 *   method: 'delete',
 *   pathItem: nothing,
 *   summary: nothing,
 *   description: nothing,
 *   requestBody: nothing,
 *   security: nothing,
 *   servers: nothing,
 *   responses: {
 *     // No content for successful deletion
 *     '204': new OasResponse({
 *       summary: nothing,
 *       description: new Present('User deleted successfully')
 *     }),
 *     '404': new OasResponse({
 *       summary: nothing,
 *       description: new Present('User not found')
 *     })
 *   }
 * });
 * ```
 *
 * @example As a schema fallback
 * ```typescript
 * import { OasVoid } from '@skmtc/core';
 * import type { OasSchema } from '@skmtc/core';
 *
 * function processSchema(schema: OasSchema | undefined): OasSchema | OasVoid {
 *   if (!schema) {
 *     return OasVoid.empty(); // Fallback for missing schemas
 *   }
 *   return schema;
 * }
 * ```
 */
export class OasVoid extends OasBase {
  /**
   * Object is part the 'schema' set which is used
   * to define data types in an OpenAPI document.
   */
  oasType = 'schema' as const
  /**
   * Constant value 'void' useful for type narrowing and tagged unions.
   */
  type = 'void' as const
  /**
   * A short summary of the value.
   */
  title: Maybe<string>
  /**
   * A description of the value.
   */
  description: Maybe<string>

  constructor(fields: VoidFields, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
  }

  static empty(): OasVoid {
    return new OasVoid({ title: nothing, description: nothing })
  }

  isRef(): this is OasRef<'schema'> {
    return false
  }

  /** Always `false`: this schema has no `readOnly`. */
  isReadOnly(): boolean {
    return false
  }

  /** Always `false`: this schema has no `writeOnly`. */
  isWriteOnly(): boolean {
    return false
  }

  resolve(): OasVoid {
    return this
  }

  resolveOnce(): OasVoid {
    return this
  }
}
