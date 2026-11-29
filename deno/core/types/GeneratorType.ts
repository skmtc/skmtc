import type { OasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import type { WebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import type { ModelEntry } from '@/dsl/model/toModelEntry.ts'

/**
 * Discriminated union of every generator configuration the dispatcher
 * recognizes. The `type` field discriminates the variant — `'oasOperation'`
 * for operation generators, `'webhook'` for webhook generators, `'model'`
 * for model generators.
 *
 * @template EnrichmentType - Optional type for custom enrichment data
 *
 * @example OAS operation generator
 * ```typescript
 * import { toOasOperationEntry } from '@skmtc/core';
 *
 * const apiClientEntry = toOasOperationEntry({
 *   id: 'api-client',
 *   transform: ({ context, operation }) => {},
 *   isSupported: ({ operation }) => operation.method === 'get'
 * });
 * // apiClientEntry.type === 'oasOperation'
 * ```
 *
 * @example Model generator
 * ```typescript
 * import { toModelEntry } from '@skmtc/core';
 *
 * const modelEntry = toModelEntry({
 *   id: 'typescript-models',
 *   transform: ({ context, ref }) => {}
 * });
 * // modelEntry.type === 'model'
 * ```
 */
export type GeneratorConfig<EnrichmentType = undefined> =
  | OasOperationEntry<EnrichmentType>
  | WebhookEntry<EnrichmentType>
  | ModelEntry<EnrichmentType>

/**
 * A name → generator-config map. Keys are arbitrary generator
 * identifiers (the same string a caller might pass to `--skip` etc.);
 * each value is a `GeneratorConfig` variant.
 *
 * The runtime treats this as a plain `Record<string, GeneratorConfig>`
 * — it iterates with `Object.values` and `Object.keys` — so the type
 * mirrors that shape. There is no per-key type narrowing: callers who
 * want type-level distinctions between specific entries can keep the
 * literal map well-typed at its definition site and only widen here at
 * the boundary.
 */
export type GeneratorsMapContainer<EnrichmentType = undefined> = Record<
  string,
  GeneratorConfig<EnrichmentType>
>
