import type { DeclaredProjection } from '@/dsl/DeclaredProjection.ts'
import type * as v from 'valibot'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { EnrichmentRequest } from '@/types/EnrichmentRequest.ts'
import type {
  IsSupportedOasOperationArgs,
  ToOasOperationPreviewModuleArgs,
  ToOasOperationEnrichmentsArgs,
  TransformOasOperationArgs
} from '@/dsl/operation/oas/types.ts'
import type { PreviewModule } from '@/types/Preview.ts'

/**
 * Configuration arguments for creating operation generator entries.
 *
 * Defines the structure for operation generator configuration including transform functions,
 * enrichment schemas, preview/mapping modules, and support validation.
 *
 * @template EnrichmentType - Type of enrichment data this operation can provide
 */
export type ToOasOperationConfigArgs<EnrichmentType = undefined> = {
  id: string
  /**
   * Every projection class this generator can insert: its own, and each one
   * of another generator that it inserts. Core reads only their statics. See
   * {@link DeclaredProjection}. Optional.
   */
  projections?: readonly DeclaredProjection[]
  transform: ({ context, operation, variant }: TransformOasOperationArgs) => void
  toEnrichmentSchema: () => v.GenericSchema<unknown, EnrichmentType>
  isSupported?: (args: IsSupportedOasOperationArgs) => boolean
  /**
   * Optional: whether this generator entry supports variants. Defaults to a
   * function returning `false` when omitted.
   */
  supportsVariant?: () => boolean
  toPreviewModule?: ({ context, operation }: ToOasOperationPreviewModuleArgs) => PreviewModule
  toEnrichmentRequest?: <RequestedEnrichment extends EnrichmentType>(
    operation: OasOperation
  ) => EnrichmentRequest<RequestedEnrichment> | undefined
  /**
   * Optional: compute the DEFAULT enrichment values for an operation from its
   * schema — the seed the CMS persists and the user then edits. Typically a
   * thin forward to the projection base's static of the same name
   * (`toEnrichmentDefaults: MyProjection.toEnrichmentDefaults`) so the logic
   * has a single home in `base.ts` while the entry exposes it to the seeding
   * pass (which walks the generator-config map, not projection classes).
   */
  toEnrichmentDefaults?: ({
    operation,
    context,
    variant
  }: ToOasOperationEnrichmentsArgs) => EnrichmentType | undefined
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
  toVariants?: (args: Omit<ToOasOperationEnrichmentsArgs, 'variant'>) => string[]
}

/**
 * The entry of an operation generator, which {@link toOasOperationEntry}
 * makes. It represents the generator to core, and a generator has one.
 *
 * `isSupported` must not read enrichments: a host can ask for the subjects
 * without them. When `toPreviewModule` uses the result of `toEnrichments`
 * on its own entry, declare the type of the entry:
 * `const entry: OasOperationEntry<EnrichmentSchema> = toOasOperationEntry(...)`.
 * Without it, TypeScript reports TS7022.
 *
 * @template EnrichmentType - The enrichments that `toEnrichmentSchema` parses
 */
export type OasOperationEntry<EnrichmentType = undefined> = {
  id: string
  type: 'oasOperation'
  /** The projection classes the entry declared; absent when it declared none. See {@link DeclaredProjection}. */
  projections?: readonly DeclaredProjection[]
  transform: ({ context, operation, variant }: TransformOasOperationArgs) => void
  toEnrichmentSchema: () => v.GenericSchema<unknown, EnrichmentType>
  /**
   * The generator's enrichments for one operation and variant, parsed with
   * {@link toEnrichmentSchema}. The factory makes it: it is not a config key.
   */
  toEnrichments: ({ context, operation, variant }: ToOasOperationEnrichmentsArgs) => EnrichmentType
  isSupported: (args: IsSupportedOasOperationArgs) => boolean
  supportsVariant: () => boolean
  toPreviewModule?: ({ context, operation }: ToOasOperationPreviewModuleArgs) => PreviewModule
  toEnrichmentRequest?: <RequestedEnrichment extends EnrichmentType>(
    operation: OasOperation
  ) => EnrichmentRequest<RequestedEnrichment> | undefined
  toEnrichmentDefaults?: ({
    operation,
    context,
    variant
  }: ToOasOperationEnrichmentsArgs) => EnrichmentType | undefined
  toVariants?: (args: Omit<ToOasOperationEnrichmentsArgs, 'variant'>) => string[]
}

/**
 * Creates a configured operation generator entry.
 *
 * Transforms operation configuration arguments into a standardized operation generator entry
 * that can be used within the SKMTC generation pipeline. Provides type-safe operation processing
 * with optional enrichment support and preview capabilities.
 *
 * @template EnrichmentType - Type of enrichment data this operation provides
 * @param config - Configuration object defining operation behavior
 * @returns Configured operation generator entry ready for pipeline integration
 *
 * @example Basic operation entry
 * ```typescript
 * import { toOperationEntry } from '@skmtc/core';
 *
 * const operationEntry = toOperationEntry({
 *   id: 'my-operation-generator',
 *   transform: ({ context, operation }) => {
 *     context.insert({ projection: MyOperation, operation });
 *   },
 *   isSupported: ({ operation }) => {
 *     return operation.method === 'POST';
 *   }
 * });
 * ```
 */
export const toOasOperationEntry = <EnrichmentType = undefined>({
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
}: ToOasOperationConfigArgs<EnrichmentType>): OasOperationEntry<EnrichmentType> => {
  return {
    id,
    type: 'oasOperation',
    projections,
    transform,
    toEnrichmentSchema,
    toEnrichments: ({ context, operation, variant }) =>
      context.parseEnrichments({
        generatorId: id,
        subjectPath: [operation.path, operation.method, variant],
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
