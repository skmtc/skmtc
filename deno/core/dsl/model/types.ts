import type { GenerateContextType } from '../../context/generateTypes.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { RefParts } from '@/helpers/refFns.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { SchemaToValueFn } from '@/types/TypeSystem.ts'
import type { ProjectionOptionsArg } from '@/types/ProjectionOptions.ts'
import type { ToWorkspacePath, WorkspacePath } from '@/types/WorkspacePath.ts'

/**
 * External constructor signature for a model projection class.
 *
 * The pipeline calls `new SomeProjection(args)` with this shape; the
 * runtime base class ({@link ModelProjectionBase}) injects `generatorKey`
 * before calling `super()`.
 */
export type ModelProjectionConstructorArgs<
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  context: GenerateContextType
  /** The model's ref (see {@link RefParts}); an `OasRef` fits it. */
  ref: RefParts
  settings: ContentSettings<EnrichmentType>
  destinationPath: WorkspacePath
} & ProjectionOptionsArg<ProjectionOptions>

export type WithTransformModel = {
  transformModel: (ref: RefParts) => void
}

export type ToModelEnrichmentsArgs = {
  /** The model's ref (see {@link RefParts}); an `OasRef` fits it. */
  ref: RefParts
  context: GenerateContextType
  /** Model variant whose enrichment should be resolved (see {@link Variant}) */
  variant: string
}

export type TransformModelArgs = {
  context: GenerateContextType
  /** The model's ref (see {@link RefParts}); an `OasRef` fits it. */
  ref: RefParts
  /**
   * The model variant the engine is dispatching for this call. The
   * engine fans out one `transform` call per variant declared in the
   * consumer's `enrichments[id][refName]` block (the whole pointer for a
   * model that is not a component) (or just `'main'`
   * when no enrichments are configured). See {@link Variant}.
   */
  variant: string
}

/**
 * Arguments a model generator's `isSupported` predicate receives at the
 * entry/dispatch boundary. The capability counterpart of
 * {@link TransformModelArgs}: it carries the resolved enrichment umbrella so
 * the predicate can gate on user config, but no schema — the predicate
 * resolves the schema itself (`context.resolveSchemaRefOnce(ref)`)
 * when it needs it, mirroring how `transform` works.
 */
export type IsSupportedModelArgs = {
  context: GenerateContextType
  /** The model's ref (see {@link RefParts}); an `OasRef` fits it. */
  ref: RefParts
  /** Model variant being probed (see {@link Variant}) */
  variant: string
}

export type ToModelPreviewModuleArgs = {
  context: GenerateContextType
  /** The model's ref (see {@link RefParts}); an `OasRef` fits it. */
  ref: RefParts
  /** Model variant the preview module describes (see {@link Variant}) */
  variant: string
}

export type ToModelMappingArgs = {
  context: GenerateContextType
  /** The model's ref (see {@link RefParts}); an `OasRef` fits it. */
  ref: RefParts
  /** Model variant the mapping module describes (see {@link Variant}) */
  variant: string
}

/**
 * Arguments for a model projection's `toIdentifierName`. Fold `options` into the name when the output
 * depends on them: definitions are cached by name and export path.
 */
export type ToModelIdentifierNameArgs<EnrichmentType = undefined, ProjectionOptions = undefined> = {
  /** The model's ref (see {@link RefParts}); an `OasRef` fits it. */
  ref: RefParts
  enrichments: EnrichmentType
  /** Model variant the identifier should disambiguate (see {@link Variant}) */
  variant: string
} & ProjectionOptionsArg<ProjectionOptions>

export type ToModelExportPathArgs<EnrichmentType = undefined, ProjectionOptions = undefined> = {
  /** The model's ref (see {@link RefParts}); an `OasRef` fits it. */
  ref: RefParts
  /** Makes the path of the file. Only `toExportPath` gets it. */
  toWorkspacePath: ToWorkspacePath
  enrichments: EnrichmentType
  /** Model variant the export path should disambiguate (see {@link Variant}) */
  variant: string
  /**
   * The name of the definition. The engine gives the name it chose, which
   * can have a counter (`settings.generate.deduplicate`). A caller of the
   * static can leave it out: the static then asks the run for it.
   */
  name?: string
} & ProjectionOptionsArg<ProjectionOptions>

/**
 * What a config's `toExportPath` gets: the arguments of the static, and
 * always the name of the definition. A path that is built from `name` is
 * the path of the name with its counter (`Interval2.java`).
 */
export type ModelExportPathConfigArgs<EnrichmentType = undefined, ProjectionOptions = undefined> =
  & ToModelExportPathArgs<EnrichmentType, ProjectionOptions>
  & { readonly name: string }

/**
 * Static structural type of a model projection class.
 *
 * Captures both the instance side (`new(...) => V`) and the static side
 * (`id`, `toIdentifierName`, `toIdentifierType`, `toExportPath`,
 * `schemaToValueFn`). Passed as a type parameter to
 * `context.insert(...)`. `ProjectionOptions` is the caller options the
 * class declares; the Drivers infer it from the constructor and statics.
 */
export type ModelProjection<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  prototype: V
} & {
  new ({
    context,
    ref,
    settings,
    destinationPath,
    options
  }: ModelProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): V
  id: string
  type: 'model'
  /**
   * The projection's language — the static inherited from the language
   * snippet base the projection class is built on
   * (`toModelProjectionBase(TsSnippet, …)`). Drivers read it
   * pre-construction (cache-hit path). SPIKE (option 2 — see `notes/lang/14`).
   */
  lang: Lang
  /** Pure: the cache-key name. */
  toIdentifierName: (args: ToModelIdentifierNameArgs<EnrichmentType, ProjectionOptions>) => string
  /**
   * Context-aware, overridable: the non-`name` parts of the identifier
   * (`type` / `typeName` / `exported`), derived from the schema. The engine
   * assembles `lang.toIdentifier({ name: toIdentifierName(args),
   * ...toIdentifierType(ref, context) })`.
   */
  toIdentifierType: (ref: RefParts, context: GenerateContextType) => IdentifierType
  toExportPath: (args: ToModelExportPathArgs<EnrichmentType, ProjectionOptions>) => WorkspacePath
  // deno-lint-ignore ban-types
} & Function

/**
 * A {@link ModelProjection} that can also handle **inline** (non-`$ref`)
 * schemas — the projection of the schema form of `insert`, which is the
 * only consumer of these two statics. The `ref` form of `insert`
 * takes the plain {@link ModelProjection}, so a generator that never
 * inserts inline schemas declares neither.
 */
export type NormalizedModelProjection<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = ModelProjection<V, EnrichmentType, ProjectionOptions> & {
  /** Builds the inline schema's value (the Definition body). */
  schemaToValueFn: SchemaToValueFn
  /**
   * Builds the Definition's identifier from a bare `fallbackName`. A
   * generator static; returns the neutral `IdentifierBase` (the engine
   * reads only `.name`).
   */
  createIdentifier: (name: string) => IdentifierBase
}
