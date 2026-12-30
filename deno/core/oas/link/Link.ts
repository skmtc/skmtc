import { emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasServer } from '../server/Server.ts'
import type { OasRef } from '../ref/Ref.ts'

/**
 * Constructor fields for {@link OasLink}.
 */
export type LinkFields = {
  /** A relative or absolute URI reference to an OAS operation (mutually exclusive with `operationId`) */
  operationRef: Maybe<string>
  /** The name of an existing, resolvable OAS operation */
  operationId: Maybe<string>
  /** A map of parameter names to values or runtime expressions passed to the linked operation */
  parameters?: Readonly<Record<string, unknown>>
  /** A value or runtime expression to use as the request body when calling the linked operation */
  requestBody?: unknown
  /** A description of the link */
  description: Maybe<string>
  /** A server to use for the linked operation */
  server: Maybe<OasServer>
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents a Link Object in the OpenAPI Specification.
 *
 * A link describes a possible design-time relationship from a response to another
 * operation — for example, how the `id` in a create response can be used as the
 * path parameter of a subsequent fetch. It names the target operation (by
 * `operationId` or `operationRef`) and how to populate its parameters and request
 * body from the current response.
 *
 * @example
 * ```typescript
 * import { OasLink, Present, nothing } from '@skmtc/core';
 *
 * const getUserByUserId = new OasLink({
 *   operationRef: nothing,
 *   server: nothing,
 *   operationId: new Present('getUser'),
 *   parameters: { userId: '$response.body#/id' },
 *   description: new Present('The `id` of the created user is the `userId` of GET /users/{userId}')
 * });
 * ```
 */
export class OasLink {
  oasType: 'link' = 'link'
  /** A URI reference to a target operation. `nothing` when `operationId` names it. */
  operationRef: Maybe<string>
  /** The `operationId` of a target operation. `nothing` when `operationRef` names it. */
  operationId: Maybe<string>
  /** Parameter values or runtime expressions for the target operation */
  parameters: Readonly<Record<string, unknown>>
  /** The request body value or runtime expression for the target operation */
  requestBody: unknown
  /** A description of the link */
  description: Maybe<string>
  /** A server to use for the target operation, or `nothing` */
  server: Maybe<OasServer>
  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>

  constructor(fields: LinkFields) {
    this.operationRef = fields.operationRef
    this.operationId = fields.operationId
    this.parameters = fields.parameters ?? emptyRecord
    this.requestBody = fields.requestBody
    this.description = fields.description
    this.server = fields.server
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }

  /** Returns true if object is a reference */
  isRef(): this is OasRef<'link'> {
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

  /** Returns itself */
  resolve(): OasLink {
    return this
  }

  resolveOnce(): OasLink {
    return this
  }
}
