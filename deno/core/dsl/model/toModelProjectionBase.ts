import type {
  GenerateContextType,
  InsertNormalizedModelArgs,
  InsertNormalizedModelOptions,
  InsertNormalizedModelReturn
} from '@/context/generateTypes.ts'
import {
  readProjectionOptions,
  type ProjectionOptionsArg,
  type ProjectionOptionsRest
} from '@/types/ProjectionOptions.ts'
import { toPeerInsertOptions, type PeerInsertOptions } from '@/types/InsertOptions.ts'
import { toModelGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import { toModelKey, type RefParts } from '@/helpers/refFns.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { Lang, LangSnippetConstructor } from '@/dsl/Lang.ts'
import type { ProjectionModelInserts } from '@/dsl/ProjectionInserts.ts'
import type { SnippetBase } from '@/dsl/SnippetBase.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { Inserted } from '@/dsl/Inserted.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasVoid } from '@/oas/void/Void.ts'
import type {
  ModelProjection,
  NormalizedModelProjection,
  ToModelEnrichmentsArgs,
  ToModelIdentifierNameArgs,
  ToModelExportPathArgs
} from '@/dsl/model/types.ts'
import type * as v from 'valibot'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import { parseEnrichmentUmbrella } from '@/enrichments/parseEnrichmentUmbrella.ts'

/**
 * Arguments accepted by classes generated via {@link toModelProjectionBase}.
 *
 * The factory injects `generatorKey` before delegating to the language
 * snippet base, so user code only supplies these fields.
 */
export type ModelProjectionArgs<EnrichmentType = undefined, ProjectionOptions = undefined> = {
  context: GenerateContextType
  settings: ContentSettings<EnrichmentType>
  /** The model's ref (see {@link RefParts}); an `OasRef` fits it. */
  ref: RefParts
} & ProjectionOptionsArg<ProjectionOptions>

type ToEnrichmentsArgs = {
  ref: RefParts
  context: GenerateContextType
  /** Model variant whose enrichment should be resolved (see {@link Variant}) */
  variant: string
}

/**
 * Configuration for {@link toModelProjectionBase}.
 *
 * Generic over the identifier-type shape `IdType`: a language veneer
 * parameterizes this config with its own `XxIdentifierType`
 * (`ModelProjectionBaseConfig<E, KtIdentifierType>`) so `toIdentifierType`'s
 * return tightens to that language's `type` vocabulary — no recast. The
 * default keeps the loose `type: string` boundary.
 *
 * Generic over `ProjectionOptions`: the caller options this projection
 * accepts, received by the identity statics and stored as `this.options`.
 */
export type ModelProjectionBaseConfig<
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
> = {
  id: string
  /**
   * Pure: the cache-key name. With no projection options,
   * `toModelContentSettings` asks for it once in a run and keeps it.
   */
  toIdentifierName: (args: ToModelIdentifierNameArgs<EnrichmentType, ProjectionOptions>) => string
  /**
   * Context-aware, overridable: the non-`name` parts of the identifier
   * (`type` / `typeName` / `exported`), derived from the schema. Runs only
   * on cache-miss. Returns `IdType` — the veneer's `XxIdentifierType`, whose
   * `type` is bound to that language's `EntityType` vocabulary (the loose
   * `string` by default). The tightening rides the type argument.
   */
  toIdentifierType: (ref: RefParts, context: GenerateContextType) => IdType
  toExportPath: (args: ToModelExportPathArgs<EnrichmentType, ProjectionOptions>) => string
  /**
   * Required composite schema for the `{ subject, generator, stack }`
   * enrichment umbrella. Required (not optional) is load-bearing: it is what
   * lets `static toEnrichments` parse cast-free. A no-enrichment generator
   * passes `emptyEnrichmentSchema`.
   */
  toEnrichmentSchema: () => v.GenericSchema<EnrichmentType>
  /**
   * Optional: compute the DEFAULT enrichment values for a model from its schema
   * — the seed the CMS persists and the user then edits (vs {@link toEnrichments},
   * which READS already-authored values). Returns the `{ subject, generator,
   * stack }` umbrella; a generator typically fills only `subject` and leaves the
   * run-constant `generator` / `stack` scopes `undefined`. Omitted → the derived
   * static returns `undefined`.
   */
  toEnrichmentDefaults?: (args: ToEnrichmentsArgs) => EnrichmentType | undefined
  /**
   * Family-level applicability predicate. Becomes a static `isSupported`
   * on the returned base class so other projections can probe it before
   * `insertModel` (the model counterpart of the operation-reference
   * protocol). When omitted, advertises support for every model.
   */
  isSupported?: (args: IsSupportedArgs) => boolean
}

/** What a model projection's `isSupported` receives. */
type IsSupportedArgs = {
  ref: RefParts
  context: GenerateContextType
}

/**
 * What a model projection gets from its base class, on `this`.
 *
 * {@link toModelProjectionBase} returns the class. The types are named because
 * `deno doc` and JSR cannot show the members of a class that a function
 * returns.
 */
export interface ModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends SnippetBase, ProjectionModelInserts {
  /** The projection's identifier, export path, variant and enrichments. */
  settings: ContentSettings<EnrichmentType>
  /** The ref this model is built for (see {@link RefParts}). */
  ref: RefParts
  /** The caller's options. */
  options: ProjectionOptions
}

/**
 * The class that {@link toModelProjectionBase} returns: its statics, and a
 * constructor that gives a {@link ModelProjectionInstance}.
 */
export interface ModelProjectionBaseClass<
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
> {
  new (
    args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>
  ): ModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: ModelProjectionInstance<EnrichmentType, ProjectionOptions>
  /** The language of the base class. See {@link LangSnippetConstructor}. */
  lang: Lang
  /** The generator's id. */
  id: string
  type: 'model'
  /** The config's `toIdentifierName`. */
  toIdentifierName: (args: ToModelIdentifierNameArgs<EnrichmentType, ProjectionOptions>) => string
  /** The config's `toIdentifierType`. */
  toIdentifierType: (ref: RefParts, context: GenerateContextType) => IdType
  /** The config's `toExportPath`. */
  toExportPath: (args: ToModelExportPathArgs<EnrichmentType, ProjectionOptions>) => string
  /** The model's enrichments, parsed with the config's `toEnrichmentSchema`. */
  toEnrichments: (args: ToModelEnrichmentsArgs) => EnrichmentType
  /** The config's `toEnrichmentDefaults`; `undefined` when it has none. */
  toEnrichmentDefaults: (args: ToModelEnrichmentsArgs) => EnrichmentType | undefined
  /** The config's `isSupported`; `true` for every model when it has none. */
  isSupported: (args: { ref: RefParts; context: GenerateContextType }) => boolean
}

/**
 * Build a model projection base class from a per-generator config.
 *
 * The returned class extends `base` — the generator's language
 * snippet base — so the projection hierarchy is language-bound at its root
 * while core stays language-blind (the base arrives as an opaque
 * constructor; core never names a concrete language class). The class
 * exposes the generator's `id`, `toIdentifierName`, `toIdentifierType`,
 * `toExportPath`, `toEnrichments`, and `isSupported` statics, inherits the
 * static `lang` from the base, and
 * injects `generatorKey` so subclasses don't have to.
 *
 * Defines NO `register` / `registerInto` — register ergonomics are typed by
 * each language's concise vocabulary, which core can't name, so they live
 * in the language package's projection-base veneer over this factory.
 *
 * The projection machinery previously hosted on `ModelProjectionBase` lives
 * here now, because the base class is no longer statically known.
 */
export const toModelProjectionBase = <
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
>(
  base: LangSnippetConstructor,
  config: ModelProjectionBaseConfig<EnrichmentType, IdType, ProjectionOptions>
): ModelProjectionBaseClass<EnrichmentType, IdType, ProjectionOptions> => {
  return class extends base {
    static id = config.id
    static type = 'model' as const

    static toIdentifierName = config.toIdentifierName.bind(config)
    static toIdentifierType = config.toIdentifierType.bind(config)
    static toExportPath = config.toExportPath.bind(config)
    static toEnrichments = ({ ref, context, variant }: ToEnrichmentsArgs): EnrichmentType => {
      // The three enrichment scopes assembled into the umbrella a generator
      // reads off `this.settings.enrichments`. Subject is per-item
      // (`[id][refName][variant]`, or the whole pointer in place of
      // `refName` for a ref that does not point at a component, `toModelKey`)
      // — the variant axis is core-owned, and the
      // engine has already asserted `'main'` exists; generator and stack are
      // run-constants (`[id][_generator]`, `[_stack]`). The required composite
      // schema parses the raw umbrella once — typed, cast-free.
      // The helper routes the reads through the recording accessor
      // (consumption audit) and reports schema-dropped keys.
      return parseEnrichmentUmbrella({
        context,
        generatorId: config.id,
        subjectSegments: [toModelKey(ref), variant],
        schema: config.toEnrichmentSchema()
      })
    }

    /**
     * Derive the seed enrichment values for a model from its schema (the CMS
     * persists these, then the user edits). Returns `undefined` when the
     * generator declares no `toEnrichmentDefaults` — the common case.
     */
    static toEnrichmentDefaults = (args: ToEnrichmentsArgs): EnrichmentType | undefined =>
      config.toEnrichmentDefaults?.call(config, args)

    static isSupported = config.isSupported ?? (() => true)

    settings: ContentSettings<EnrichmentType>
    ref: RefParts
    options: ProjectionOptions

    constructor(args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>) {
      super({
        context: args.context,
        generatorKey: toModelGeneratorKey({
          generatorId: config.id,
          ref: args.ref,
          variant: args.settings.variant ?? DEFAULT_VARIANT
        })
      })

      this.ref = args.ref
      this.settings = args.settings
      this.options = readProjectionOptions<ProjectionOptions>(args)
    }

    insertModel<
      V extends GeneratedValue,
      PeerEnrichmentType = undefined,
      PeerProjectionOptions = undefined
    >(
      projection: ModelProjection<V, PeerEnrichmentType, PeerProjectionOptions>,
      ref: RefParts,
      ...rest: ProjectionOptionsRest<
        PeerInsertOptions<PeerProjectionOptions>,
        PeerProjectionOptions
      >
    ): Inserted<V, PeerEnrichmentType> {
      return this.context.insertModel(projection, ref, {
        ...toPeerInsertOptions(rest),
        destinationPath: this.settings.exportPath
      })
    }

    insertNormalizedModel<
      V extends GeneratedValue,
      Schema extends OasSchema | OasRef<'schema'> | OasVoid,
      PeerEnrichmentType = undefined,
      PeerProjectionOptions = undefined
    >(
      projection: NormalizedModelProjection<V, PeerEnrichmentType, PeerProjectionOptions>,
      { schema, fallbackName }: Omit<InsertNormalizedModelArgs<Schema>, 'destinationPath'>,
      ...rest: ProjectionOptionsRest<
        InsertNormalizedModelOptions<PeerProjectionOptions>,
        PeerProjectionOptions
      >
    ): InsertNormalizedModelReturn<V, Schema> {
      return this.context.insertNormalizedModel(
        projection,
        {
          schema,
          fallbackName,
          destinationPath: this.settings.exportPath
        },
        ...rest
      )
    }
  }
}
