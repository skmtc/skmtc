import { emptyArray, emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasParameter } from '../parameter/Parameter.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasServer } from '../server/Server.ts'

/**
 * Constructor fields for {@link OasPathItem}.
 */
export type PathItemFields = {
  /** Optional summary for the path item */
  summary: Maybe<string>
  /** Optional description for the path item */
  description: Maybe<string>
  /** Parameters that are applicable for all operations on this path */
  parameters?: readonly (OasParameter | OasRef<'parameter'>)[] | undefined
  /** Servers that replace the document's servers for all operations on this path */
  servers: Maybe<OasServer[]>
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents a Path Item Object in the OpenAPI Specification.
 *
 * The `OasPathItem` class describes operations available on a single API path.
 * It serves as a container for HTTP operations (GET, POST, PUT, DELETE, etc.)
 * and can define parameters that apply to all operations on the path.
 *
 * This class provides path-level configuration and shared parameters that
 * reduce duplication across operations on the same endpoint.
 *
 * ## Key Features
 *
 * - **Operation Container**: Groups HTTP methods for a single path
 * - **Shared Parameters**: Path-level parameters for all operations
 * - **Documentation**: Summary and description for the path
 * - **Extension Support**: Custom fields for additional metadata
 * - **Parameter Inheritance**: Parameters shared across all operations
 *
 * @example Basic path item with shared parameters
 * ```typescript
 * import { OasPathItem, OasParameter, OasString, Present, nothing } from '@skmtc/core';
 *
 * const userPathItem = new OasPathItem({
 *   summary: new Present('User operations'),
 *   description: new Present('Operations for managing individual users'),
 *   servers: nothing,
 *   parameters: [
 *     new OasParameter({
 *       style: nothing,
 *       name: 'userId',
 *       location: 'path',
 *       required: true,
 *       schema: new Present(new OasString({
 *         title: nothing,
 *         description: nothing,
 *         format: new Present('uuid'),
 *         default: nothing,
 *         pattern: nothing,
 *         enums: nothing,
 *         maxLength: nothing,
 *         minLength: nothing,
 *         example: nothing
 *       })),
 *       description: new Present('Unique identifier for the user')
 *     })
 *   ]
 * });
 * ```
 *
 * @example Path with common headers
 * ```typescript
 * import { OasPathItem, OasParameter, Present, nothing } from '@skmtc/core';
 * import type { OasString } from '@skmtc/core';
 *
 * // A string with `pattern: '^Bearer .+$'`, and one with `enums: ['v1', 'v2']`
 * declare const bearerSchema: OasString
 * declare const versionSchema: OasString
 *
 * const apiPathItem = new OasPathItem({
 *   summary: new Present('API endpoint'),
 *   description: new Present('Authenticated endpoint requiring API key'),
 *   servers: nothing,
 *   parameters: [
 *     new OasParameter({
 *       style: nothing,
 *       name: 'Authorization',
 *       location: 'header',
 *       required: true,
 *       schema: new Present(bearerSchema),
 *       description: new Present('Bearer token for authentication')
 *     }),
 *     new OasParameter({
 *       style: nothing,
 *       name: 'Accept-Version',
 *       location: 'header',
 *       required: false,
 *       schema: new Present(versionSchema),
 *       description: new Present('API version preference')
 *     })
 *   ]
 * });
 * ```
 */
export class OasPathItem {
  oasType: 'pathItem' = 'pathItem'
  summary: Maybe<string>
  description: Maybe<string>
  parameters: readonly (OasParameter | OasRef<'parameter'>)[]
  /** Servers that replace the document's servers for all operations on this path */
  servers: Maybe<OasServer[]>
  extensionFields: Readonly<Record<string, unknown>>

  constructor(fields: PathItemFields) {
    this.summary = fields.summary
    this.description = fields.description
    this.parameters = fields.parameters ?? emptyArray
    this.servers = fields.servers
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }
}
