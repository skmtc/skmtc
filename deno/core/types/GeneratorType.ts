import type { OasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import type { WebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import type { ModelEntry } from '@/dsl/model/toModelEntry.ts'

/**
 * An Entry of any kind: the object that represents a generator to core. The
 * `type` field tells the kinds apart — `'oasOperation'` for operation
 * generators, `'webhook'` for webhook generators, `'model'` for model
 * generators.
 *
 * @template EnrichmentType - Optional type for custom enrichment data
 *
 * @example OAS operation generator
 * ```typescript
 * import { emptyEnrichmentSchema, toOasOperationEntry } from '@skmtc/core';
 *
 * const apiClientEntry = toOasOperationEntry({
 *   id: 'api-client',
 *   toEnrichmentSchema: () => emptyEnrichmentSchema,
 *   transform: ({ context, operation }) => {},
 *   isSupported: ({ operation }) => operation.method === 'get'
 * });
 * // apiClientEntry.type === 'oasOperation'
 * ```
 *
 * @example Model generator
 * ```typescript
 * import { emptyEnrichmentSchema, toModelEntry } from '@skmtc/core';
 *
 * const modelEntry = toModelEntry({
 *   id: 'typescript-models',
 *   toEnrichmentSchema: () => emptyEnrichmentSchema,
 *   transform: ({ context, ref }) => {}
 * });
 * // modelEntry.type === 'model'
 * ```
 */
export type GeneratorEntry<EnrichmentType = undefined> =
  | OasOperationEntry<EnrichmentType>
  | WebhookEntry<EnrichmentType>
  | ModelEntry<EnrichmentType>

/**
 * A map of Entries. Its keys can be any string: core finds an Entry, and
 * applies `settings.skip` and `settings.include`, by the Entry's `id`. Each
 * value is a `GeneratorEntry`.
 *
 * The runtime treats this as a plain `Record<string, GeneratorEntry>`
 * — it iterates with `Object.values` and `Object.keys` — so the type
 * mirrors that shape. There is no per-key type narrowing: callers who
 * want type-level distinctions between specific Entries can keep the
 * literal map well-typed at its definition site and only widen here at
 * the boundary.
 */
export type GeneratorsMapContainer<EnrichmentType = undefined> = Record<
  string,
  GeneratorEntry<EnrichmentType>
>
