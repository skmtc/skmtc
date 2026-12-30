import type { EmptyEnrichments, Maybe, WebhookProjectionConstructorArgs } from '@skmtc/core'
import { WebhookHandlerBase } from './base.ts'
import { toPayloadType } from './toPayloadType.ts'
import type { PayloadObject } from './toPayloadType.ts'

/**
 * The webhook-handler projection. For each webhook, emits a typed handler
 * signature the consumer implements to RECEIVE the inbound payload:
 *
 * ```ts
 * export type NewPetWebhookHandler =
 *   (payload: { id: string; name?: string }) => void | Promise<void>
 * ```
 *
 * Inverted semantics vs an operation generator: this is a *receiver*, not a
 * client call — `payload` is what the server delivers to the handler, not a
 * body the consumer sends. A webhook with no object payload takes `unknown`.
 */
export class WebhookHandler extends WebhookHandlerBase {
  payloadType: Maybe<PayloadObject>

  constructor(args: WebhookProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.payloadType = toPayloadType(args)
  }

  override toString(): string {
    return `(payload: ${this.payloadType.valueOr('unknown')}) => void | Promise<void>`
  }
}
