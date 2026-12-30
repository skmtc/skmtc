import { emptyArray, emptyRecord } from '@/helpers/empty.ts'
import { Maybe } from '@/dsl/Nothing.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import { omitEmpty } from '@/helpers/omitEmpty.ts'
import type { Method } from '../../types/Method.ts'
import type { OasPathItem } from '../pathItem/PathItem.ts'
import type { OasParameter } from '../parameter/Parameter.ts'
import type { OasParameterLocation } from '../parameter/parameter-types.ts'
import type { OasRequestBody } from '../requestBody/RequestBody.ts'
import type { OasResponse } from '../response/Response.ts'
import { toPrimaryResponseCode } from '../response/toPrimaryResponseCode.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSecurityRequirement } from '../securityRequirement/SecurityRequirement.ts'
import type { OasExternalDocs } from '../externalDocs/ExternalDocs.ts'
import type { OasServer } from '../server/Server.ts'
import { OasBase } from '@/types/OasBase.ts'
import { leftOutFlags, type LeftOutFlags, toLeftOutFlags, toWrittenFlag } from '@/oas/writtenFlags.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toEffectiveParameters } from '@/oas/operation/toEffectiveParameters.ts'

/**
 * Fields for an OpenAPI 3.1 webhook.
 *
 * Structurally a webhook is an Operation Object (same `parameters`,
 * `requestBody`, `responses`, …) keyed by a **name** rather than a URL
 * path. The semantics are *inverted* relative to a REST operation,
 * though: the server initiates the call, so `requestBody` is the payload
 * delivered *to* the consumer's handler and `responses` is what the
 * handler returns to acknowledge. That inversion is why webhooks are a
 * distinct subject ({@link OasWebhook}), not an {@link OasOperation} with
 * a flag — see notes/openapi-3.1-webhooks-and-parser-architecture.md §6.2.
 */
export type WebhookFields = {
  /** The webhook name (the `webhooks` map key — NOT a URL path) */
  name: string
  /** The HTTP method for this webhook */
  method: Method
  /** What the path item says for each of its operations, or `nothing` when it says nothing: the path item of this webhook */
  pathItem: Maybe<OasPathItem>
  /** Unique identifier for the webhook operation */
  operationId: Maybe<string>
  /** Brief summary of the webhook */
  summary: Maybe<string>
  /** Tags for organizing webhooks in documentation */
  tags?: readonly string[] | undefined
  /** Detailed description of the webhook */
  description: Maybe<string>
  /** Parameters accepted by this webhook (e.g. inbound headers) */
  parameters?: readonly (OasParameter | OasRef<'parameter'>)[] | undefined
  /** Payload delivered to the handler for this webhook */
  requestBody: Maybe<OasRequestBody | OasRef<'requestBody'>>
  /** Acknowledgement responses the handler returns, mapped by status code */
  responses: Record<string, OasResponse | OasRef<'response'>>
  /** Security requirements for this webhook */
  security: Maybe<OasSecurityRequirement[]>
  /** Whether this webhook is deprecated */
  deprecated?: boolean | undefined
  /** External documentation for this webhook */
  externalDocs: Maybe<OasExternalDocs>
  /** OpenAPI specification extensions */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Servers for this webhook */
  servers: Maybe<OasServer[]>
}

/**
 * Represents an OpenAPI 3.1 webhook — a third OAS subject, peer to
 * {@link OasOperation} and the schema/model subjects.
 *
 * Kept OUT of {@link OasDocument.operations} (it lives in
 * {@link OasDocument.webhooks}) so existing client/SDK generators never
 * receive one: webhook code generation is a *receiver/handler* concern,
 * not a client-call concern.
 *
 * Carries webhook-semantic accessors named for the RECEIVER —
 * `toPayload`/`toPayloadSchema` (the received payload), `toParams` (inbound
 * params), `toAckResponse`/`toAckResponseCode` (the ack the handler returns).
 * These deliberately avoid the client-framed {@link OasOperation} names
 * (`toRequestBody`, `toSuccessResponse`) so the inversion stays explicit in
 * generator code. (Signature-verification helpers still accrue on demand.)
 */
export class OasWebhook extends OasBase {
  /** Type identifier for OAS webhook objects */
  oasType: 'webhook' = 'webhook'

  /** The webhook name (the `webhooks` map key — NOT a URL path) */
  name: string
  /** The HTTP method for this webhook */
  method: Method
  /** What the path item says for each of its operations, or `nothing` when it says nothing: the path item of this webhook */
  pathItem: Maybe<OasPathItem>
  /** Unique identifier for the webhook operation. `nothing` when the document gives none. */
  operationId: Maybe<string>
  /** Brief summary of the webhook */
  summary: Maybe<string>
  /** Tags for organizing webhooks in documentation */
  tags: readonly string[]
  /** Detailed description of the webhook */
  description: Maybe<string>
  /** Parameters accepted by this webhook */
  parameters: readonly (OasParameter | OasRef<'parameter'>)[]
  /** Payload delivered to the handler for this webhook. `nothing` when it has none. */
  requestBody: Maybe<OasRequestBody | OasRef<'requestBody'>>
  /** Acknowledgement responses mapped by status code */
  responses: Record<string, OasResponse | OasRef<'response'>>
  /** Security requirements for this webhook */
  security: Maybe<OasSecurityRequirement[]>
  /** Whether this webhook is deprecated. The default is `false`. */
  deprecated: boolean
  /** External documentation for this webhook. `nothing` when it has none. */
  externalDocs: Maybe<OasExternalDocs>
  /** OpenAPI specification extensions */
  extensionFields: Readonly<Record<string, unknown>>
  /** Servers for this webhook */
  servers: Maybe<OasServer[]>

  /** The flags that were left out, for `toJSON`: see {@link toWrittenFlag}. */
  readonly [leftOutFlags]: LeftOutFlags

  constructor(fields: WebhookFields, context?: ParseContextType) {
    super(context)
    this.name = fields.name
    this.method = fields.method
    this.pathItem = fields.pathItem
    this.operationId = fields.operationId
    this.summary = fields.summary
    this.tags = fields.tags ?? emptyArray
    this.description = fields.description
    this.parameters = fields.parameters ?? emptyArray
    this.requestBody = fields.requestBody
    this.responses = fields.responses
    this.security = fields.security
    this.deprecated = fields.deprecated ?? false
    this.externalDocs = fields.externalDocs
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.servers = fields.servers
    this[leftOutFlags] = toLeftOutFlags(fields, ['deprecated'])
  }

  /**
   * The received-payload body — the request body the API delivers TO the
   * consumer's handler. Webhook semantics are inverted: this is what the
   * handler RECEIVES, not what a client sends. A `$ref` body is resolved.
   * `nothing` when there is no body.
   */
  toPayload(): Maybe<OasRequestBody> {
    return this.requestBody.map(body => body.resolve())
  }

  /**
   * The schema of the received payload for `mediaType`, an exact lookup —
   * the inbound body shape a handler generator writes a type for. Without
   * `mediaType`, the media type `OasRequestBody.toJsonContent` picks.
   * `nothing` when there is no body or no schema for that media type.
   */
  toPayloadSchema(mediaType?: string): Maybe<OasRef<'schema'>> {
    return this.toPayload().map(payload => payload.toSchema(mediaType))
  }

  /**
   * The inbound parameters that apply to this webhook, path item parameters
   * included, with references unresolved. Mirrors
   * {@link OasOperation.toEffectiveParameters}.
   *
   * @returns the parameters, path item's first
   */
  toEffectiveParameters(): (OasParameter | OasRef<'parameter'>)[] {
    return toEffectiveParameters({ own: this.parameters, shared: this.pathItem.map(({ parameters }) => parameters).valueOr(emptyArray) })
  }

  /**
   * Resolve the inbound parameters (e.g. the signature/headers a handler
   * receives), optionally filtered by location. Mirrors
   * {@link OasOperation.toParams}, path item parameters included; the
   * parameters carry the same shape, only their direction is inbound.
   *
   * @throws {DanglingRefError} when a parameter is a reference that names nothing
   */
  toParams(filter?: OasParameterLocation[]): OasParameter[] {
    return this.toEffectiveParameters()
      .map(param => param.resolve())
      .filter(param => (filter?.length ? filter.includes(param.location) : true))
  }

  /**
   * The status code of the primary acknowledgement response — the lowest 2xx
   * the handler returns to ack the delivery, falling back to `default`. Named
   * for the receiver: a webhook's `responses` are what the handler RETURNS,
   * not what a client receives (cf. {@link OasOperation.toSuccessResponseCode}).
   * `nothing` when none is declared.
   */
  toAckResponseCode(): Maybe<string> {
    return toPrimaryResponseCode(this.responses)
  }

  /**
   * The primary acknowledgement response definition (the body/headers the
   * handler returns), or `nothing` when none is declared.
   */
  toAckResponse(): Maybe<OasResponse | OasRef<'response'>> {
    return this.toAckResponseCode().map(code => Maybe.fromUndefined(this.responses[code]))
  }

  /**
   * Serializes the webhook to a plain JavaScript object.
   */
  toJSON(): object {
    return {
      name: this.name,
      method: this.method,
      operationId: omitNothing(this.operationId),
      summary: omitNothing(this.summary),
      description: omitNothing(this.description),
      tags: omitEmpty(this.tags),
      parameters: omitEmpty(this.parameters),
      requestBody: omitNothing(this.requestBody),
      responses: this.responses,
      security: omitNothing(this.security),
      deprecated: toWrittenFlag(this, 'deprecated'),
      ...this.extensionFields
    }
  }
}
