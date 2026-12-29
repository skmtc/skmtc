import type { EmptyEnrichments } from '@skmtc/core'
import { toTsWebhookProjectionBase } from '@skmtc/lang-typescript'
import { toPascalCase } from './toPascalCase.ts'
import denoJson from '../deno.json' with { type: 'json' }

/**
 * Projection base for the TypeScript webhook-handler generator.
 *
 * Identifier: `<PascalName>WebhookHandler`, emitted as `export type` (type
 * `'type'`). Export path: `@/webhooks/<PascalName>.generated.ts`. No
 * enrichments: the entry states `emptyEnrichmentSchema`, and the base takes
 * its type.
 */
export const WebhookHandlerBase = toTsWebhookProjectionBase<EmptyEnrichments>({
  id: denoJson.name,
  toIdentifierName({ webhook }) {
    return `${toPascalCase(webhook.name)}WebhookHandler`
  },
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath({ webhook, toWorkspacePath }) {
    return toWorkspacePath(`@/webhooks/${toPascalCase(webhook.name)}.generated.ts`)
  }
})
