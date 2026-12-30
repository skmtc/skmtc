import type { DeclaredProjection } from '@/dsl/DeclaredProjection.ts'
import type * as v from 'valibot'
import type { OasWebhook } from '@/oas/webhook/Webhook.ts'
import type { EnrichmentRequest } from '@/types/EnrichmentRequest.ts'
import type {
  IsSupportedWebhookArgs,
  ToWebhookPreviewModuleArgs,
  ToWebhookEnrichmentsArgs,
  TransformWebhookArgs
} from '@/dsl/webhook/types.ts'
import type { PreviewModule } from '@/types/Preview.ts'

/**
 * Configuration arguments for creating webhook generator entries.
 *
 * Mirrors {@link ToOasOperationConfigArgs} for the 3.1 webhook subject —
 * the field that varies is `webhook` (an {@link OasWebhook}) in place of
 * `operation`.
 *
 * @template EnrichmentType - Type of enrichment data this webhook can provide
 */
export type ToWebhookConfigArgs<EnrichmentType = undefined> = {
  id: string
  /**
   * Every projection class this generator can insert: its own, and each one
   * of another generator that it inserts. Core reads only their statics. See
   * {@link DeclaredProjection}. Optional.
   */
  projections?: readonly DeclaredProjection[]
  transform: ({ context, webhook, variant }: TransformWebhookArgs) => void
  toEnrichmentSchema: () => v.GenericSchema<unknown, EnrichmentType>
  isSupported?: (args: IsSupportedWebhookArgs) => boolean
  /**
   * Optional: whether this generator entry supports variants. Defaults to a
   * function returning `false` when omitted.
   */
  supportsVariant?: () => boolean
  toPreviewModule?: ({ context, webhook }: ToWebhookPreviewModuleArgs) => PreviewModule
  toEnrichmentRequest?: <RequestedEnrichment extends EnrichmentType>(
    webhook: OasWebhook
  ) => EnrichmentRequest<RequestedEnrichment> | undefined
  toEnrichmentDefaults?: ({
    webhook,
    context,
    variant
  }: ToWebhookEnrichmentsArgs) => EnrichmentType | undefined
  /**
   * Optional: the variants that the seed has for a subject beside `main`.
   * The engine calls `toEnrichmentDefaults` one time for `main` and one time
   * for each name, and writes each result under its name. `main` is always
   * in the seed of a subject, named here or not. The engine asks only for a
   * subject that has a seed as `main`. Without it the seed has `main` only.
   * A run does not call it: the variants of a run are the keys of the
   * subject in the config. An entry with `toVariants` reports
   * `supportsVariant: true`, unless it sets that key.
   */
  toVariants?: (args: Omit<ToWebhookEnrichmentsArgs, 'variant'>) => string[]
}

/**
 * The entry of a webhook generator, which {@link toWebhookEntry} makes. It
 * represents the generator to core, and a generator has one.
 *
 * `isSupported` must not read enrichments: a host can ask for the subjects
 * without them. When `toPreviewModule` uses the result of `toEnrichments`
 * on its own entry, declare the type of the entry:
 * `const entry: WebhookEntry<EnrichmentSchema> = toWebhookEntry(...)`.
 * Without it, TypeScript reports TS7022.
 *
 * @template EnrichmentType - The enrichments that `toEnrichmentSchema` parses
 */
export type WebhookEntry<EnrichmentType = undefined> = {
  id: string
  type: 'webhook'
  /** The projection classes the entry declared; absent when it declared none. See {@link DeclaredProjection}. */
  projections?: readonly DeclaredProjection[]
  transform: ({ context, webhook, variant }: TransformWebhookArgs) => void
  toEnrichmentSchema: () => v.GenericSchema<unknown, EnrichmentType>
  /**
   * The generator's enrichments for one webhook and variant, parsed with
   * {@link toEnrichmentSchema}. The factory makes it: it is not a config key.
   */
  toEnrichments: ({ context, webhook, variant }: ToWebhookEnrichmentsArgs) => EnrichmentType
  isSupported: (args: IsSupportedWebhookArgs) => boolean
  supportsVariant: () => boolean
  toPreviewModule?: ({ context, webhook }: ToWebhookPreviewModuleArgs) => PreviewModule
  toEnrichmentRequest?: <RequestedEnrichment extends EnrichmentType>(
    webhook: OasWebhook
  ) => EnrichmentRequest<RequestedEnrichment> | undefined
  toEnrichmentDefaults?: ({
    webhook,
    context,
    variant
  }: ToWebhookEnrichmentsArgs) => EnrichmentType | undefined
  toVariants?: (args: Omit<ToWebhookEnrichmentsArgs, 'variant'>) => string[]
}

/**
 * Creates a configured webhook generator entry.
 *
 * Sibling of {@link toOasOperationEntry} for the OpenAPI 3.1 webhook
 * subject. Webhooks have inverted semantics (handler/receiver, not client
 * call), so they are a distinct subject — never routed through an operation
 * generator. The enrichment routing is `[id][name][method][variant]`,
 * mirroring the operation `[id][path][method][variant]` with the webhook
 * name in the `path` slot.
 *
 * @example Basic webhook entry
 * ```typescript
 * import { toWebhookEntry } from '@skmtc/core';
 *
 * const webhookEntry = toWebhookEntry({
 *   id: 'webhook-handlers',
 *   transform: ({ context, webhook }) => {
 *     context.insert({ projection: MyHandler, webhook });
 *   }
 * });
 * ```
 */
export const toWebhookEntry = <EnrichmentType = undefined>({
  id,
  projections,
  transform,
  toEnrichmentSchema,
  isSupported,
  supportsVariant,
  toPreviewModule,
  toEnrichmentRequest,
  toEnrichmentDefaults,
  toVariants
}: ToWebhookConfigArgs<EnrichmentType>): WebhookEntry<EnrichmentType> => {
  return {
    id,
    type: 'webhook',
    projections,
    transform,
    toEnrichmentSchema,
    toEnrichments: ({ context, webhook, variant }) =>
      context.parseEnrichments({
        generatorId: id,
        subjectPath: [webhook.name, webhook.method, variant],
        schema: toEnrichmentSchema()
      }),
    isSupported: isSupported ?? (() => true),
    // An entry that names variants for the seed has a variant axis.
    supportsVariant: supportsVariant ?? (() => toVariants !== undefined),
    toPreviewModule,
    toEnrichmentRequest,
    toEnrichmentDefaults,
    toVariants
  }
}
