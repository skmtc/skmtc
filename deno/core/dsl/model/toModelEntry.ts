import type { DeclaredProjection } from '@/dsl/DeclaredProjection.ts'
import { toModelKey, type RefParts } from '@/helpers/refFns.ts'
import type { EnrichmentRequest } from '@/types/EnrichmentRequest.ts'
import type {
  TransformModelArgs,
  ToModelPreviewModuleArgs,
  ToModelEnrichmentsArgs,
  IsSupportedModelArgs
} from './types.ts'
import type { PreviewModule } from '@/types/Preview.ts'
import type * as v from 'valibot'

type ToModelEntryArgs<EnrichmentType = undefined> = {
  /** The generator's id: the `name` in its `deno.json`. */
  id: string
  /**
   * Every projection class this generator can insert: its own, and each one
   * of another generator that it inserts. Core reads only their statics. See
   * {@link DeclaredProjection}. Optional.
   */
  projections?: readonly DeclaredProjection[]
  /** Inserts the generator's projection for one variant of one model. */
  transform: ({ context, ref, variant }: TransformModelArgs) => void
  /**
   * The schema of the generator's enrichments. A generator with none gives
   * {@link emptyEnrichmentSchema}.
   */
  toEnrichmentSchema: () => v.GenericSchema<unknown, EnrichmentType>
  /**
   * Whether the generator supports a model. One that it does not is recorded
   * as `notSupported`, and `transform` is not called for it. Resolve the schema
   * here when the answer depends on it (`context.resolveSchemaRefOnce(ref)`).
   * Defaults to supporting every model.
   */
  isSupported?: (args: IsSupportedModelArgs) => boolean
  /**
   * Optional: whether this generator entry supports variants. Defaults to a
   * function returning `false` when omitted.
   */
  supportsVariant?: () => boolean
  /** Optional: the preview module of a model. */
  toPreviewModule?: ({ context, ref, variant }: ToModelPreviewModuleArgs) => PreviewModule
  /** Optional: asks for a model's enrichments. See {@link EnrichmentRequest}. */
  toEnrichmentRequest?: <RequestedEnrichment extends EnrichmentType>(
    ref: RefParts
  ) => EnrichmentRequest<RequestedEnrichment> | undefined
  /** Optional: the enrichments a model starts with, derived from the document. */
  toEnrichmentDefaults?: ({
    ref,
    context,
    variant
  }: ToModelEnrichmentsArgs) => EnrichmentType | undefined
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
  toVariants?: (args: Omit<ToModelEnrichmentsArgs, 'variant'>) => string[]
}

/**
 * The entry of a model generator, which {@link toModelEntry} makes. It
 * represents the generator to core, and a generator has one.
 *
 * `isSupported` must not read enrichments: a host can ask for the subjects
 * without them. When `toPreviewModule` uses the result of `toEnrichments`
 * on its own entry, declare the type of the entry:
 * `const entry: ModelEntry<EnrichmentSchema> = toModelEntry(...)`.
 * Without it, TypeScript reports TS7022.
 *
 * @template EnrichmentType - The enrichments that `toEnrichmentSchema` parses
 */
export type ModelEntry<EnrichmentType = undefined> = {
  id: string
  type: 'model'
  /** The projection classes the entry declared; absent when it declared none. See {@link DeclaredProjection}. */
  projections?: readonly DeclaredProjection[]
  transform: ({ context, ref, variant }: TransformModelArgs) => void
  isSupported: (args: IsSupportedModelArgs) => boolean
  supportsVariant: () => boolean
  toPreviewModule?: ({ context, ref, variant }: ToModelPreviewModuleArgs) => PreviewModule
  toEnrichmentSchema: () => v.GenericSchema<unknown, EnrichmentType>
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
  toVariants?: (args: Omit<ToModelEnrichmentsArgs, 'variant'>) => string[]
}

/**
 * Creates the entry of a model generator: what the generator's `mod.ts`
 * exports, and what the engine runs.
 *
 * The engine calls `transform` for each model of the document that the
 * generator supports and the settings do not leave out, once for each variant.
 * `transform` inserts the generator's projection into its file.
 *
 * @template EnrichmentType - The enrichments that `toEnrichmentSchema` parses
 * @param args - Configuration for the model entry
 * @returns The entry, for the generator to export
 *
 * @example A generator with no enrichments
 * ```typescript
 * import { emptyEnrichmentSchema, toModelEntry, type EmptyEnrichments } from '@skmtc/core'
 * import { MyProjection } from './MyProjection.ts'
 * import denoJson from '../deno.json' with { type: 'json' }
 *
 * export const myEntry = toModelEntry<EmptyEnrichments>({
 *   id: denoJson.name,
 *   projections: [MyProjection],
 *   toEnrichmentSchema: () => emptyEnrichmentSchema,
 *   transform({ context, ref, variant }) {
 *     context.insert({ projection: MyProjection, ref, variant })
 *   }
 * })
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
  toEnrichmentDefaults,
  toVariants
}: ToModelEntryArgs<EnrichmentType>): ModelEntry<EnrichmentType> => {
  return {
    id,
    type: 'model',
    projections,
    transform,
    isSupported: isSupported ?? (() => true),
    // An entry that names variants for the seed has a variant axis.
    supportsVariant: supportsVariant ?? (() => toVariants !== undefined),
    toPreviewModule,
    toEnrichmentSchema,
    toEnrichments: ({ context, ref, variant }) =>
      context.parseEnrichments({
        generatorId: id,
        subjectPath: [toModelKey(ref), variant],
        schema: toEnrichmentSchema()
      }),
    toEnrichmentRequest,
    toEnrichmentDefaults,
    toVariants
  }
}
