import type { DeclaredProjection } from '@/dsl/DeclaredProjection.ts'
import { toModelKey, type RefParts } from '@/helpers/refFns.ts'
import type { EnrichmentRequest } from '@/types/EnrichmentRequest.ts'
import type {
  TransformModelArgs,
  ToModelPreviewModuleArgs,
  ToModelMappingArgs,
  ToModelEnrichmentsArgs,
  IsSupportedModelArgs
} from './types.ts'
import type { PreviewModule } from '@/types/Preview.ts'
import type * as v from 'valibot'

type ToModelEntryArgs<EnrichmentType = undefined> = {
  id: string
  /**
   * Every projection class this generator can insert: its own, and each one
   * of another generator that it inserts. Core reads only their statics. See
   * {@link DeclaredProjection}. Optional.
   */
  projections?: readonly DeclaredProjection[]
  transform: ({ context, ref, variant }: TransformModelArgs) => void
  toEnrichmentSchema: () => v.GenericSchema<EnrichmentType>
  isSupported?: (args: IsSupportedModelArgs) => boolean
  /**
   * Optional: whether this generator entry supports variants. Defaults to a
   * function returning `false` when omitted.
   */
  supportsVariant?: () => boolean
  toPreviewModule?: ({ context, ref, variant }: ToModelPreviewModuleArgs) => PreviewModule
  toEnrichmentRequest?: <RequestedEnrichment extends EnrichmentType>(
    ref: RefParts
  ) => EnrichmentRequest<RequestedEnrichment> | undefined
  toEnrichmentDefaults?: ({
    ref,
    context,
    variant
  }: ToModelEnrichmentsArgs) => EnrichmentType | undefined
}

export type ModelEntry<EnrichmentType = undefined> = {
  id: string
  type: 'model'
  /** The projection classes the entry declared; absent when it declared none. See {@link DeclaredProjection}. */
  projections?: readonly DeclaredProjection[]
  transform: ({ context, ref, variant }: TransformModelArgs) => void
  isSupported: (args: IsSupportedModelArgs) => boolean
  supportsVariant: () => boolean
  toPreviewModule?: ({ context, ref, variant }: ToModelPreviewModuleArgs) => PreviewModule
  toEnrichmentSchema: () => v.GenericSchema<EnrichmentType>
  /**
   * The generator's enrichments for one model and variant, parsed with
   * {@link toEnrichmentSchema}. The factory makes it: it is not a config key.
   */
  toEnrichments: ({ context, ref, variant }: ToModelEnrichmentsArgs) => EnrichmentType
  toEnrichmentRequest?: <RequestedEnrichment extends EnrichmentType>(
    ref: RefParts
  ) => EnrichmentRequest<RequestedEnrichment> | undefined
  toEnrichmentDefaults?: ({
    ref,
    context,
    variant
  }: ToModelEnrichmentsArgs) => EnrichmentType | undefined
}

/**
 * Creates a model transformation entry for the SKMTC pipeline.
 *
 * This function creates a standardized model entry that defines how to transform
 * OpenAPI schema objects into model artifacts. Model entries are used by the
 * generation pipeline to process schemas and create output files.
 *
 * The resulting entry includes transformation logic, preview generation,
 * mapping generation, enrichment handling, and schema validation.
 *
 * @template EnrichmentType - Type of enrichments that can be applied to models
 * @param args - Configuration for the model entry
 * @param args.id - Unique identifier for this model entry
 * @param args.transform - Function to transform schemas into artifacts
 * @param args.isSupported - Optional capability gate; a model whose predicate
 *   returns `false` is recorded `notSupported` and its `transform` is skipped.
 *   Resolve the schema inside the predicate when needed
 *   (`context.resolveSchemaRefOnce(ref)`). Defaults to supporting every model.
 * @param args.toPreviewModule - Optional function to generate preview modules
 * @param args.toEnrichmentSchema - Optional function to provide enrichment validation
 * @param args.toEnrichmentRequest - Optional function to request enrichments
 * @returns Model entry object for use in the generation pipeline
 *
 * @example Basic model entry
 * ```typescript
 * import { toModelEntry } from '@skmtc/core';
 *
 * const typeScriptModelEntry = toModelEntry({
 *   id: 'typescript-models',
 *   transform: ({ context, ref }) => {
 *     context.insertModel(TsModel, ref);
 *   },
 *   toPreviewModule: ({ context, ref }) => ({
 *     group: 'forms',
 *     title: `${ref.refName} Model`,
 *     description: 'Generated TypeScript interface'
 *   })
 * });
 * ```
 *
 * @example Model entry with enrichments
 * ```typescript
 * const validationModelEntry = toModelEntry({
 *   id: 'validation-schemas',
 *   transform: ({ context, ref }) => {
 *     context.insertModel(ValidationModel, ref);
 *   },
 *   toEnrichmentSchema: () => v.object({
 *     strict: v.optional(v.boolean()),
 *     nullable: v.optional(v.boolean())
 *   }),
 *   toEnrichmentRequest: (ref) => ({
 *     path: `models.${ref.refName}`,
 *     schema: enrichmentSchema
 *   })
 * });
 * ```
 */
export const toModelEntry = <EnrichmentType = undefined>({
  id,
  projections,
  transform,
  isSupported,
  supportsVariant,
  toPreviewModule,
  toEnrichmentSchema,
  toEnrichmentRequest,
  toEnrichmentDefaults
}: ToModelEntryArgs<EnrichmentType>): ModelEntry<EnrichmentType> => {
  return {
    id,
    type: 'model',
    projections,
    transform,
    isSupported: isSupported ?? (() => true),
    supportsVariant: supportsVariant ?? (() => false),
    toPreviewModule,
    toEnrichmentSchema,
    toEnrichments: ({ context, ref, variant }) =>
      context.parseEnrichments({
        generatorId: id,
        subjectPath: [toModelKey(ref), variant],
        schema: toEnrichmentSchema()
      }),
    toEnrichmentRequest,
    toEnrichmentDefaults
  }
}
