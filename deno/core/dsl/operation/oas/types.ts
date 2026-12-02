import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { Index } from '@/dsl/Index.ts'
import type { GeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { ProjectionOptionsArg } from '@/types/ProjectionOptions.ts'

/**
 * External constructor signature for an OAS operation projection class.
 *
 * The pipeline calls `new SomeProjection(args)` with this shape; the
 * runtime base class injects `generatorKey` before calling `super()`.
 */
export type OasOperationProjectionConstructorArgs<
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  context: GenerateContextType
  settings: ContentSettings<EnrichmentType>
  operation: OasOperation
} & ProjectionOptionsArg<ProjectionOptions>

export type TransformOasOperationArgs = {
  context: GenerateContextType
  operation: OasOperation
  /**
   * The operation variant the engine is dispatching for this call. The
   * engine fans out one `transform` call per variant declared in the
   * consumer's `enrichments[id][path][method]` block (or just `'main'`
   * when no enrichments are configured). See {@link Variant}.
   */
  variant: string
}

export type WithTransformOasOperation = {
  transformOperation: (operation: OasOperation) => void
}

/**
 * The argument of `isSupported` on the entry of an operation generator: one
 * operation and one of its variants.
 *
 * In a run, the engine calls `isSupported` for each variant, before it applies
 * `include` and `skip` from the settings. When the result is `false`, the
 * engine records `notSupported` and does not call `transform`.
 */
export type IsSupportedOasOperationArgs = {
  context: GenerateContextType
  operation: OasOperation
  /** Operation variant being probed (see {@link Variant}) */
  variant: string
}

export type ToOasOperationEnrichmentsArgs = {
  operation: OasOperation
  context: GenerateContextType
  /** Operation variant whose enrichment should be resolved (see {@link Variant}) */
  variant: string
}

export type ToOasOperationPreviewModuleArgs = {
  context: GenerateContextType
  operation: OasOperation
  /** Operation variant the preview module describes (see {@link Variant}) */
  variant: string
}

export type ToOasOperationMappingArgs = {
  context: GenerateContextType
  operation: OasOperation
  /** Operation variant the mapping module describes (see {@link Variant}) */
  variant: string
}

/**
 * Arguments for an OAS operation projection's `toIdentifierName`. Fold `options` into the name when the output
 * depends on them: definitions are cached by name and export path.
 */
export type ToOasOperationIdentifierNameArgs<
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  operation: OasOperation
  enrichments: EnrichmentType
  /** Operation variant the identifier should disambiguate (see {@link Variant}) */
  variant: string
} & ProjectionOptionsArg<ProjectionOptions>

/**
 * Arguments for a projection's `toGeneratorKey` static. `settings` carries
 * the identifier, enrichments and variant the key may be built from.
 */
export type ToGeneratorKeyArgs<EnrichmentType = undefined> = {
  operation: OasOperation
  settings: ContentSettings<EnrichmentType>
}

/**
 * Arguments for a projection's `toIndex` static — the same
 * `(operation, enrichments, variant)` its identity siblings receive, and run
 * on the same cache-check path, so it must be pure and cheap.
 */
export type ToOasOperationIndexArgs<EnrichmentType = undefined> = {
  operation: OasOperation
  enrichments: EnrichmentType
  /** Variant the Index should disambiguate (see {@link Variant}) */
  variant: string
}

export type ToOasOperationExportPathArgs<
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  operation: OasOperation
  enrichments: EnrichmentType
  /** Operation variant the export path should disambiguate (see {@link Variant}) */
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
 * the path of the name with its counter.
 */
export type OasOperationExportPathConfigArgs<
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> =
  & ToOasOperationExportPathArgs<EnrichmentType, ProjectionOptions>
  & { readonly name: string }

/**
 * Static structural type of an Index projection class — a projection whose
 * VALUE is an {@link Index}.
 *
 * Nothing is declared: the constraint is the value's own type, so a
 * projection whose value holds no definitions is not assignable here. An
 * Index takes no caller options: its identity is its file and path, shared
 * by every subject that inserts into it.
 */
// deno-lint-ignore no-explicit-any
export type OasOperationIndexProjection<EnrichmentType = any> = OasOperationProjection<
  GeneratedValue & Index,
  EnrichmentType
> & {
  /** Required here: an Index is keyed on its file and path, never its subject. */
  toGeneratorKey: (args: ToGeneratorKeyArgs<EnrichmentType>) => GeneratorKey
}

/**
 * Static structural type of an OAS operation projection class.
 *
 * Captures both the instance side (`new(...) => V`) and the static side
 * (`id`, `toIdentifierName`, `toIdentifierType`, `toExportPath`).
 * Passed as a type parameter to
 * `context.insertOperation(...)`. `ProjectionOptions` is the caller options
 * the class declares; the Drivers infer it from the constructor and statics.
 */
export type OasOperationProjection<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  prototype: V
} & {
  new ({
    context,
    settings,
    operation,
    options
  }: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): V
  id: string
  type: 'oasOperation'
  /**
   * The projection's language — the static inherited from the language
   * snippet base the projection class is built on
   * (`toOasOperationProjectionBase(TsSnippet, …)`). Drivers read
   * it ephemerally at each use site, pre-construction (cache-hit path).
   */
  lang: Lang
  /** Pure: the cache-key name. */
  toIdentifierName: (
    args: ToOasOperationIdentifierNameArgs<EnrichmentType, ProjectionOptions>
  ) => string
  /**
   * Context-aware, overridable: the non-`name` parts of the identifier,
   * derived from the operation/schema. The engine assembles
   * `lang.toIdentifier({ name: toIdentifierName(args),
   * ...toIdentifierType(operation, context) })`.
   */
  toIdentifierType: (operation: OasOperation, context: GenerateContextType) => IdentifierType
  toExportPath: (args: ToOasOperationExportPathArgs<EnrichmentType, ProjectionOptions>) => string
  /**
   * How this projection's key is computed. A subject's projection keys on
   * its subject; an Index keys on its file and path. The Driver
   * reads it rather than branching on which kind it holds.
   *
   * Optional: a hand-rolled projection may omit it
   * and is keyed on its subject, which is what every projection did before
   * Indexes existed.
   */
  toGeneratorKey?: (args: ToGeneratorKeyArgs<EnrichmentType>) => GeneratorKey
  /**
   * The Index projection this projection's definition is inserted into,
   * rather than the file's Index. Absent for a definition at the file level
   * — the common case. The engine finds or creates the Index.
   *
   * The definition's file is its Index's: when this is present, the static
   * `toExportPath` that the factory bases build answers with the Index's
   * file, and the file plan reads that. The Index is chosen
   * from the operation and its enrichments only, never from caller options:
   * the file plan asks before any insert, so it has no options to pass.
   */
  toIndex?: (
    args: ToOasOperationIndexArgs<EnrichmentType>
  ) => OasOperationIndexProjection
  // deno-lint-ignore ban-types
} & Function
