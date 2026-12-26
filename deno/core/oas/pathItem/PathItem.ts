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
 * import { OasPathItem, OasParameter, OasString, Present } from '@skmtc/core';
 * import { fillers } from '@skmtc/core/testing';
 *
 * const userPathItem = new OasPathItem({
 *   ...fillers.OasPathItem,
 *   summary: new Present('User operations'),
 *   description: new Present('Operations for managing individual users'),
 *   parameters: [
 *     new OasParameter({
 *       ...fillers.OasParameter,
 *       name: 'userId',
 *       in: 'path',
 *       required: true,
 *       schema: new OasString({ ...fillers.OasString, format: new Present('uuid') }),
 *       description: new Present('Unique identifier for the user')
 *     })
 *   ]
 * });
 * ```
 *
 * @example Path with common headers
 * ```typescript
 * const apiPathItem = new OasPathItem({
 *   ...fillers.OasPathItem,
 *   summary: new Present('API endpoint'),
 *   description: new Present('Authenticated endpoint requiring API key'),
 *   parameters: [
 *     new OasParameter({
 *       ...fillers.OasParameter,
 *       name: 'Authorization',
 *       in: 'header',
 *       required: true,
 *       schema: new OasString({ ...fillers.OasString, pattern: new Present('^Bearer .+$') }),
 *       description: new Present('Bearer token for authentication')
 *     }),
 *     new OasParameter({
 *       ...fillers.OasParameter,
 *       name: 'Accept-Version',
 *       in: 'header',
 *       required: false,
 *       schema: new OasString({ ...fillers.OasString, enum: ['v1', 'v2'] }),
 *       description: new Present('API version preference')
 *     })
 *   ]
 * });
 * ```
 *
 * @example RESTful resource path
 * ```typescript
 * const resourcePathItem = new OasPathItem({
 *   ...fillers.OasPathItem,
 *   summary: new Present('Product resource'),
 *   description: new Present('CRUD operations for product management'),
 *   parameters: [
 *     new OasParameter({
 *       ...fillers.OasParameter,
 *       name: 'productId',
 *       in: 'path',
 *       required: true,
 *       schema: new OasInteger({ ...fillers.OasInteger, minimum: new Present(1) }),
 *       description: new Present('Product identifier')
 *     }),
 *     new OasParameter({
 *       ...fillers.OasParameter,
 *       name: 'include',
 *       in: 'query',
 *       required: false,
 *       schema: new OasString({ ...fillers.OasString, enum: ['details', 'reviews', 'images'] }),
 *       description: new Present('Additional data to include in response')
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
