import { toOasOperationGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { GeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import type {
  InsertNormalizedModelArgs,
  InsertNormalizedModelOptions,
  InsertNormalizedModelReturn
} from '@/context/generateTypes.ts'
import { readProjectionOptions, type ProjectionOptionsRest } from '@/types/ProjectionOptions.ts'
import { toPeerInsertOptions, type PeerInsertOptions } from '@/types/InsertOptions.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { Lang, LangSnippetConstructor } from '@/dsl/Lang.ts'
import type {
  ProjectionModelInserts,
  ProjectionOperationInserts
} from '@/dsl/ProjectionInserts.ts'
import type { SnippetBase } from '@/dsl/SnippetBase.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { Inserted } from '@/dsl/Inserted.ts'
import type { ModelProjection, NormalizedModelProjection } from '@/dsl/model/types.ts'
import type { RefParts } from '@/helpers/refFns.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasVoid } from '@/oas/void/Void.ts'
import type {
  OasOperationIndexProjection,
  ToGeneratorKeyArgs,
  OasOperationProjection,
  OasOperationProjectionConstructorArgs,
  ToOasOperationEnrichmentsArgs,
  ToOasOperationIndexArgs,
  ToOasOperationIdentifierNameArgs,
  ToOasOperationExportPathArgs,
  OasOperationExportPathConfigArgs
} from '@/dsl/operation/oas/types.ts'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import { findActiveRun, isNamedOperationProjection } from '@/dsl/activeRun.ts'
import { withDefinitionName } from '@/dsl/withDefinitionName.ts'

/**
 * Configuration for {@link toOasOperationProjectionBase}.
 *
 * Generic over the language `L`: a language veneer parameterizes this config
 * (`OasOperationProjectionBaseConfig<E, KtIdentifierType>`) so
 * `toIdentifierType`'s return tightens to that language's `type` vocabulary —
 * no recast.
 */
export type OasOperationProjectionBaseConfig<
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
> = {
  id: string
  /** Pure: the cache-key name (the cache-check path runs this). */
  toIdentifierName: (
    args: ToOasOperationIdentifierNameArgs<EnrichmentType, ProjectionOptions>
  ) => string
  /**
   * Context-aware, overridable: the non-`name` parts of the identifier,
   * derived from the operation/schema. Runs only on cache-miss. Returns this
   * language's `XxIdentifierType` (`IdType`; the loose `type: string` by
   * default); the tightening rides the type argument.
   */
  toIdentifierType: (operation: OasOperation, context: GenerateContextType) => IdType
  /**
   * Optional: compute the DEFAULT enrichment values for an operation from its
   * schema — the seed the CMS persists and the user then edits (vs
   * the entry's `toEnrichments`, which READS already-authored values). Returns the
   * `{ subject, generator, stack }` umbrella; a generator typically fills only
   * `subject` (per-operation defaults) and leaves the run-constant `generator` /
   * `stack` scopes `undefined`. Omitted → the derived static returns
   * `undefined` (the generator advertises no defaults).
   */
  toEnrichmentDefaults?: (args: ToEnrichmentsArgs) => EnrichmentType | undefined
} & OasOperationFileOrIndex<EnrichmentType, ProjectionOptions>

/**
 * A config's `toExportPath`. `name` is the name the run gave the definition,
 * which can have a counter: build the path from `name` where the file must
 * have the name of the declaration.
 */
type ToExportPath<EnrichmentType, ProjectionOptions> = (
  args: OasOperationExportPathConfigArgs<EnrichmentType, ProjectionOptions>
) => string

/**
 * The Index this projection's definition is inserted into, rather than the
 * file's Index. The engine finds the Index, or creates it from the same
 * operation, so the generator never looks it up.
 *
 * Shaped like its identity siblings, and run on the same cache-check path,
 * so it must be pure. It returns the Index class rather than naming one,
 * which also defers the reference to call time — a module-level reference
 * between a definition and its Index is one more way to build the load-order
 * cycles a leaf module exists to break. The Index is chosen from the
 * operation and its enrichments only: the file plan asks before any insert,
 * so it has no caller options to pass.
 */
type ToIndex<EnrichmentType, ProjectionOptions> = (
  args: ToOasOperationIndexArgs<EnrichmentType>
) => OasOperationIndexProjection

/**
 * Where a projection's definition goes: a file of its own (`toExportPath`),
 * or an Index (`toIndex`), whose file is then its file. A projection in an
 * Index need not state a file; when it does, the Index's file still wins.
 */
export type OasOperationFileOrIndex<EnrichmentType = undefined, ProjectionOptions = undefined> =
  | {
    toExportPath: ToExportPath<EnrichmentType, ProjectionOptions>
    toIndex?: ToIndex<EnrichmentType, ProjectionOptions>
  }
  | {
    toIndex: ToIndex<EnrichmentType, ProjectionOptions>
    toExportPath?: undefined
  }

/**
 * The export path of a projection's config: its Index's file when it states
 * `toIndex`, else its own `toExportPath`. Outside the class because it
 * narrows the config once, when the class is built, and it reads the config
 * and never the class, so the static answers the same for every class that
 * shares it (see `DeclaredProjection`).
 *
 * The Index is asked with the projection's enrichments. An Index and its
 * entries belong to one generator and share its enrichment schema.
 */
export const toExportPathOf = <EnrichmentType, ProjectionOptions>(
  config: OasOperationFileOrIndex<EnrichmentType, ProjectionOptions>
): ToExportPath<EnrichmentType, ProjectionOptions> => {
  const { toIndex, toExportPath } = config

  // The Index decides the file: a projection that also states a path of its
  // own is still placed in its Index's file, and the plan must say the same.
  if (toIndex !== undefined) {
    // An Index takes no caller options, so they are not passed on.
    // Called as the Driver calls the static: bound to its config.
    return args =>
      toIndex.call(config, args).toExportPath({
        operation: args.operation,
        enrichments: args.enrichments,
        variant: args.variant
      })
  }

  // The config type gives one of the two; a hand-built config may not.
  if (toExportPath === undefined) {
    throw new Error('A projection states toExportPath, toIndex, or both.')
  }

  return toExportPath.bind(config)
}

type NamingConfig<EnrichmentType, ProjectionOptions> = {
  toIdentifierName: (
    args: ToOasOperationIdentifierNameArgs<EnrichmentType, ProjectionOptions>
  ) => string
} & OasOperationFileOrIndex<EnrichmentType, ProjectionOptions>

/** The statics `toIdentifierName` and `toExportPath` of a class. Each reads the class it is called on. */
type NamingStatics<EnrichmentType, ProjectionOptions> = {
  toIdentifierName: (
    this: unknown,
    args: ToOasOperationIdentifierNameArgs<EnrichmentType, ProjectionOptions>
  ) => string
  toExportPath: (
    this: unknown,
    args: ToOasOperationExportPathArgs<EnrichmentType, ProjectionOptions>
  ) => string
}

/**
 * The statics `toIdentifierName` and `toExportPath` that the class of an
 * operation projection and the class of an Index have.
 *
 * In a run, `toIdentifierName` is the name the run gave the operation: the
 * config's name, or that name with a counter when another operation has it
 * (`settings.generate.deduplicate`). The static only reads that name. It is
 * the config's name when the run has not named the operation, for the run
 * itself, outside a run, and when the static is called away from its class.
 *
 * `toExportPath` gives the config the name of the definition with the other
 * arguments: the caller's, or else what `toIdentifierName` of the class
 * answers. The name is asked for only when the config reads it.
 */
export const toNamingStatics = <EnrichmentType, ProjectionOptions>(
  config: NamingConfig<EnrichmentType, ProjectionOptions>
): NamingStatics<EnrichmentType, ProjectionOptions> => {
  const toConfigPath = toExportPathOf(config)

  return {
    toIdentifierName(args) {
      const run = isNamedOperationProjection(this) ? findActiveRun() : undefined
      const named = isNamedOperationProjection(this)
        ? run?.findOperationName({
          projection: this,
          operation: args.operation,
          variant: args.variant,
          options: args.options
        })
        : undefined

      return named ?? config.toIdentifierName(args)
    },
    toExportPath(args) {
      const named = isNamedOperationProjection(this) ? this : undefined

      return toConfigPath(
        withDefinitionName(args, () => named?.toIdentifierName(args) ?? config.toIdentifierName(args))
      )
    }
  }
}

type ToEnrichmentsArgs = {
  operation: OasOperation
  context: GenerateContextType
  /** Operation variant whose enrichment should be resolved (see {@link Variant}) */
  variant: string
}

/**
 * What an operation projection gets from its base class, on `this`.
 *
 * {@link toOasOperationProjectionBase} returns the class. The types are named
 * because `deno doc` and JSR cannot show the members of a class that a
 * function returns.
 */
export interface OasOperationProjectionInstance<
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> extends SnippetBase, ProjectionModelInserts, ProjectionOperationInserts {
  /** The projection's identifier, export path, variant and enrichments. */
  settings: ContentSettings<EnrichmentType>
  /** The operation this projection is built for. */
  operation: OasOperation
  /** The caller's options. */
  options: ProjectionOptions
}

/**
 * The statics that the class of an operation projection and the class of an
 * Index share.
 */
export interface OasOperationBaseStatics<
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
> {
  /** The language of the base class. See {@link LangSnippetConstructor}. */
  lang: Lang
  /** The generator's id. */
  id: string
  type: 'oasOperation'
  /** The config's `toIdentifierName`. */
  toIdentifierName: (
    args: ToOasOperationIdentifierNameArgs<EnrichmentType, ProjectionOptions>
  ) => string
  /** The config's `toIdentifierType`. */
  toIdentifierType: (operation: OasOperation, context: GenerateContextType) => IdType
  /** The export path of the config's Index, or else the config's `toExportPath`. */
  toExportPath: (args: ToOasOperationExportPathArgs<EnrichmentType, ProjectionOptions>) => string
  /** The config's `toIndex`; `undefined` when it has none. */
  toIndex: ((args: ToOasOperationIndexArgs<EnrichmentType>) => OasOperationIndexProjection) | undefined
  /**
   * The key of the definition. An operation projection's key holds the
   * generator and the subject. An Index's key holds the generator, the file
   * and the path of the Index, and never the subject.
   */
  toGeneratorKey(args: ToGeneratorKeyArgs<EnrichmentType>): GeneratorKey
}

/**
 * The class that {@link toOasOperationProjectionBase} returns: its statics, and
 * a constructor that gives an {@link OasOperationProjectionInstance}.
 */
export interface OasOperationProjectionBaseClass<
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
> extends OasOperationBaseStatics<EnrichmentType, IdType, ProjectionOptions> {
  new (
    args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>
  ): OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  /** Calls the config's `toEnrichmentDefaults`; returns `undefined` when it has none. */
  toEnrichmentDefaults: (args: ToOasOperationEnrichmentsArgs) => EnrichmentType | undefined
}

/**
 * Build an OAS operation projection base class from a per-generator config.
 *
 * The returned class extends `base` — the generator's language
 * snippet base — so the projection hierarchy is language-bound at its root
 * while core stays language-blind (the base arrives as an opaque
 * constructor; core never names a concrete language class). The class
 * exposes the generator's `id`, `toIdentifierName`, `toIdentifierType`,
 * and `toExportPath` statics, inherits the
 * static `lang`
 * from the base, and injects `generatorKey` so subclasses don't have to.
 *
 * Defines NO `register` / `registerInto` — register ergonomics are typed by
 * each language's concise vocabulary, which core can't name, so they live
 * in the language package's projection-base veneer over this factory.
 *
 * The projection machinery previously hosted on
 * `OasOperationProjectionBase` lives here now, because the base class is no
 * longer statically known.
 */
export const toOasOperationProjectionBase = <
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
>(
  base: LangSnippetConstructor,
  config: OasOperationProjectionBaseConfig<EnrichmentType, IdType, ProjectionOptions>
): OasOperationProjectionBaseClass<EnrichmentType, IdType, ProjectionOptions> => {
  const naming = toNamingStatics(config)

  return class extends base {
    static id = config.id
    /**
     * How this projection's key is computed — read by the Driver so it can
     * check a cache hit without knowing whether it holds a subject's
     * projection or an Index.
     *
     * The generator id is the generator's `deno.json` name and is never
     * overridden: a clone takes a new id by changing that name.
     */
    static toGeneratorKey({
      operation,
      settings
    }: ToGeneratorKeyArgs<EnrichmentType>): GeneratorKey {
      return toOasOperationGeneratorKey({
        generatorId: this.id,
        operation,
        variant: settings.variant ?? DEFAULT_VARIANT
      })
    }

    static type = 'oasOperation' as const

    static toIdentifierName = naming.toIdentifierName
    static toIdentifierType = config.toIdentifierType.bind(config)
    static toExportPath = naming.toExportPath
    static toIndex = config.toIndex?.bind(config)

    /**
     * Derive the seed enrichment values for an operation from its schema (the
     * CMS persists these, then the user edits). Returns `undefined` when the
     * generator declares no `toEnrichmentDefaults` — the common case.
     */
    static toEnrichmentDefaults = (args: ToEnrichmentsArgs): EnrichmentType | undefined =>
      config.toEnrichmentDefaults?.call(config, args)

    settings: ContentSettings<EnrichmentType>
    operation: OasOperation
    options: ProjectionOptions

    constructor(args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>) {
      super({
        context: args.context,
        // `new.target` is the most-derived class, so the key is the one that
        // its `toGeneratorKey` gives.
        generatorKey: new.target.toGeneratorKey({
          operation: args.operation,
          settings: args.settings
        })
      })

      this.operation = args.operation
      this.settings = args.settings
      this.options = readProjectionOptions<ProjectionOptions>(args)
    }

    insertOperation<
      V extends GeneratedValue,
      PeerEnrichmentType = undefined,
      PeerProjectionOptions = undefined
    >(
      projection: OasOperationProjection<V, PeerEnrichmentType, PeerProjectionOptions>,
      operation: OasOperation,
      ...rest: ProjectionOptionsRest<
        PeerInsertOptions<PeerProjectionOptions>,
        PeerProjectionOptions
      >
    ): Inserted<V, PeerEnrichmentType> {
      return this.context.insertOperation({
        projection,
        operation,
        destinationPath: this.settings.exportPath,
        ...toPeerInsertOptions(rest)
      })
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
