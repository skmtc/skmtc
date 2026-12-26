import { nothing, type Nothing } from '@/dsl/Nothing.ts'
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
 *   ...OasVoid.filler,
 *   title: new Present('No Content'),
 *   description: new Present('Operation completed successfully with no response body')
 * });
 *
 * // Used for HTTP 204 No Content responses
 * ```
 *
 * @example Using the empty factory method
 * ```typescript
 * const voidSchema = OasVoid.empty();
 *
 * // Equivalent to new OasVoid(OasVoid.filler)
 * // Commonly used as a fallback or placeholder
 * ```
 *
 * @example In operation responses
 * ```typescript
 * const deleteOperation = new OasOperation({
 *   ...OasOperation.filler,
 *   path: '/users/{id}',
 *   method: 'delete',
 *   responses: {
 *     '204': new OasResponse({
 *       ...OasResponse.filler,
 *       description: new Present('User deleted successfully'),
 *       content: {
 *         // No content for successful deletion
 *       }
 *     }),
 *     '404': new OasResponse({
 *       ...OasResponse.filler,
 *       description: new Present('User not found')
 *     })
 *   }
 * });
 *
 * // The void response indicates successful deletion with no return value
 * ```
 *
 * @example As a schema fallback
 * ```typescript
 * function processSchema(schema: OasSchema | undefined): OasSchema {
 *   if (!schema) {
 *     return OasVoid.empty(); // Fallback for missing schemas
 *   }
 *   return schema;
 * }
 *
 * // Ensures type safety even when schemas are missing
 * ```
 *
 * @example In optional object properties
 * ```typescript
 * const userProfile = new OasObject({
 *   ...OasObject.filler,
 *   properties: {
 *     name: new OasString({ ...OasString.filler, description: new Present('User name') }),
 *     avatar: new OasString({
 *       ...OasString.filler,
 *       description: new Present('Avatar URL'),
 *       nullable: true
 *     }),
 *     // Some properties might be processed as void if not defined
 *     metadata: processOptionalSchema(rawSchema.metadata) // might return OasVoid
 *   }
 * });
 * ```
 *
 * @example HTTP operations with void responses
 * ```typescript
 * // Common HTTP operations that return void/empty content:
 *
 * // DELETE - Resource removal
 * const deleteResponse = new OasVoid({
 *   ...OasVoid.filler,
 *   title: new Present('Deletion Successful'),
 *   description: new Present('Resource was successfully deleted')
 * });
 *
 * // PUT - Update with no response body
 * const updateResponse = new OasVoid({
 *   ...OasVoid.filler,
 *   title: new Present('Update Successful'),
 *   description: new Present('Resource was successfully updated')
 * });
 *
 * // POST - Action with no return value
 * const actionResponse = new OasVoid({
 *   ...OasVoid.filler,
 *   title: new Present('Action Completed'),
 *   description: new Present('Action was successfully performed')
 * });
 * ```
 *
 * @example In code generation
 * ```typescript
 * class TypeScriptGenerator extends ModelProjectionBase {
 *   generateType(schema: OasSchema): string {
 *     if (schema.type === 'void') {
 *       return 'void'; // TypeScript void type
 *     }
 *     // Handle other types...
 *     return 'unknown';
 *   }
 * }
 *
 * // Generates:
 * // async function deleteUser(id: string): Promise<void>
 * ```
 */
export class OasVoid extends OasBase {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<Record<'title' | 'description', Nothing>> = Object.freeze({
    title: nothing,
    description: nothing
  })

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
