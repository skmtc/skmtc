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
import type { RefParts } from '@/helpers/refFns.ts'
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
  ToModelExportPathArgs,
  ModelExportPathConfigArgs
} from '@/dsl/model/types.ts'
import { withDefinitionName } from '@/dsl/withDefinitionName.ts'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import { findActiveRun, isNamedModelProjection } from '@/dsl/activeRun.ts'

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
  /**
   * The file of the definition. `name` is the name the run gave it, which
   * can have a counter: build the path from `name` where the file must have
   * the name of the declaration.
   */
  toExportPath: (args: ModelExportPathConfigArgs<EnrichmentType, ProjectionOptions>) => string
  /**
   * Optional: compute the DEFAULT enrichment values for a model from its schema
   * — the seed the CMS persists and the user then edits (vs the entry's `toEnrichments`,
   * which READS already-authored values). Returns the `{ subject, generator,
   * stack }` umbrella; a generator typically fills only `subject` and leaves the
   * run-constant `generator` / `stack` scopes `undefined`. Omitted → the derived
   * static returns `undefined`.
   */
  toEnrichmentDefaults?: (args: ToEnrichmentsArgs) => EnrichmentType | undefined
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
  /** The config's `toExportPath`, with the name of the run when the caller gives none. */
  toExportPath: (args: ToModelExportPathArgs<EnrichmentType, ProjectionOptions>) => string
  /** Calls the config's `toEnrichmentDefaults`; returns `undefined` when it has none. */
  toEnrichmentDefaults: (args: ToModelEnrichmentsArgs) => EnrichmentType | undefined
}

/**
 * Build a model projection base class from a per-generator config.
 *
 * The returned class extends `base` — the generator's language
 * snippet base — so the projection hierarchy is language-bound at its root
 * while core stays language-blind (the base arrives as an opaque
 * constructor; core never names a concrete language class). The class
 * exposes the generator's `id`, `toIdentifierName`, `toIdentifierType`,
 * and `toExportPath` statics, inherits the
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

    /**
     * The name of a model. In a run it is the name the run gave the model:
     * the config's name, or that name with a counter when another model has
     * it (`settings.generate.deduplicate`). The static only reads that name.
     * It is the config's name when the run has not named the model, for the
     * run itself, outside a run, and when the static is called away from its
     * class (`const { toIdentifierName } = Projection`).
     */
    static toIdentifierName(
      this: unknown,
      args: ToModelIdentifierNameArgs<EnrichmentType, ProjectionOptions>
    ): string {
      const run = isNamedModelProjection(this) ? findActiveRun() : undefined
      const named =
        run !== undefined && isNamedModelProjection(this)
          ? run.findModelName({
              projection: this,
              ref: args.ref,
              variant: args.variant,
              options: args.options
            })
          : undefined

      return named ?? config.toIdentifierName(args)
    }

    static toIdentifierType = config.toIdentifierType.bind(config)

    /**
     * The file of a model. The config gets the name of the definition with
     * the other arguments: the caller's, or else what the static
     * `toIdentifierName` of this class answers, which in a run is the name
     * of the run. The name is asked for only when the config reads it.
     */
    static toExportPath(
      this: unknown,
      args: ToModelExportPathArgs<EnrichmentType, ProjectionOptions>
    ): string {
      const named = isNamedModelProjection(this) ? this : undefined

      return config.toExportPath(
        withDefinitionName(args, () => named?.toIdentifierName(args) ?? config.toIdentifierName(args))
      )
    }

    /**
     * Derive the seed enrichment values for a model from its schema (the CMS
     * persists these, then the user edits). Returns `undefined` when the
     * generator declares no `toEnrichmentDefaults` — the common case.
     */
    static toEnrichmentDefaults = (args: ToEnrichmentsArgs): EnrichmentType | undefined =>
      config.toEnrichmentDefaults?.call(config, args)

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
