import { nothing } from '@/dsl/Nothing.ts'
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
 * import { OasPathItem, OasParameter, OasString } from '@skmtc/core';
 *
 * const userPathItem = new OasPathItem({
 *   ...OasPathItem.leftOut,
 *   summary: 'User operations',
 *   description: 'Operations for managing individual users',
 *   parameters: [
 *     new OasParameter({
 *       ...OasParameter.leftOut,
 *       name: 'userId',
 *       in: 'path',
 *       required: true,
 *       schema: new OasString({ ...OasString.leftOut, format: 'uuid' }),
 *       description: 'Unique identifier for the user'
 *     })
 *   ]
 * });
 * ```
 *
 * @example Path with common headers
 * ```typescript
 * const apiPathItem = new OasPathItem({
 *   ...OasPathItem.leftOut,
 *   summary: 'API endpoint',
 *   description: 'Authenticated endpoint requiring API key',
 *   parameters: [
 *     new OasParameter({
 *       ...OasParameter.leftOut,
 *       name: 'Authorization',
 *       in: 'header',
 *       required: true,
 *       schema: new OasString({ ...OasString.leftOut, pattern: '^Bearer .+$' }),
 *       description: 'Bearer token for authentication'
 *     }),
 *     new OasParameter({
 *       ...OasParameter.leftOut,
 *       name: 'Accept-Version',
 *       in: 'header',
 *       required: false,
 *       schema: new OasString({ ...OasString.leftOut, enum: ['v1', 'v2'] }),
 *       description: 'API version preference'
 *     })
 *   ]
 * });
 * ```
 *
 * @example RESTful resource path
 * ```typescript
 * const resourcePathItem = new OasPathItem({
 *   ...OasPathItem.leftOut,
 *   summary: 'Product resource',
 *   description: 'CRUD operations for product management',
 *   parameters: [
 *     new OasParameter({
 *       ...OasParameter.leftOut,
 *       name: 'productId',
 *       in: 'path',
 *       required: true,
 *       schema: new OasInteger({ ...OasInteger.leftOut, minimum: 1 }),
 *       description: 'Product identifier'
 *     }),
 *     new OasParameter({
 *       ...OasParameter.leftOut,
 *       name: 'include',
 *       in: 'query',
 *       required: false,
 *       schema: new OasString({ ...OasString.leftOut, enum: ['details', 'reviews', 'images'] }),
 *       description: 'Additional data to include in response'
 *     })
 *   ]
 * });
 * ```
 */
export class OasPathItem {
  /** Every `Maybe` input as `nothing`: the inputs when the document leaves them all out. */
  static readonly leftOut = Object.freeze({
    summary: nothing,
    description: nothing,
    servers: nothing
  })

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
