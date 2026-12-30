import { toProjectionInsert } from '@/dsl/toProjectionInsert.ts'
import type { ProjectionInsert } from '@/dsl/toProjectionInsert.ts'
import { toOasOperationGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { GeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import { readProjectionOptions } from '@/types/ProjectionOptions.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { Lang, LangSnippetConstructor } from '@/dsl/Lang.ts'
import type {
  ProjectionInserts
} from '@/dsl/ProjectionInserts.ts'
import type { SnippetBase } from '@/dsl/SnippetBase.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { Inserted } from '@/dsl/Inserted.ts'
import type {
  ToGeneratorKeyArgs,
  OasOperationProjectionConstructorArgs,
  ToOasOperationEnrichmentsArgs,
  ToOasOperationIdentifierNameArgs,
  ToOasOperationExportPathArgs,
  OasOperationExportPathConfigArgs
} from '@/dsl/operation/oas/types.ts'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import { toNamingStatics } from '@/dsl/operation/oas/toNamingStatics.ts'
import type { WorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'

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
  /**
   * The file of the definition. Leave it out for a projection with no file
   * of its own: it is inserted into an Index, and is written only there.
   */
  toExportPath?: ToExportPath<EnrichmentType, ProjectionOptions>
}

/**
 * A config's `toExportPath`. `name` is the name the run gave the definition,
 * which can have a counter: build the path from `name` where the file must
 * have the name of the declaration.
 */
type ToExportPath<EnrichmentType, ProjectionOptions> = (
  args: OasOperationExportPathConfigArgs<EnrichmentType, ProjectionOptions>
) => WorkspacePath

/**
 * The export path of a projection's config. Outside the class because it
 * reads the config and never the class, so the static answers the same for
 * every class that shares it (see `DeclaredProjection`).
 */
const toExportPathOf = <EnrichmentType, ProjectionOptions>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, IdentifierType, ProjectionOptions>
): ToExportPath<EnrichmentType, ProjectionOptions> => {
  const { toExportPath } = config

  // A projection with no file of its own is asked for a path only by mistake.
  if (toExportPath === undefined) {
    return () => {
      throw new Error('The projection has no file of its own. Insert it into an Index.')
    }
  }

  return toExportPath.bind(config)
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
> extends SnippetBase, ProjectionInserts {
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
  /** The config's `toExportPath`. It throws for a projection with no file of its own. */
  toExportPath: (args: ToOasOperationExportPathArgs<EnrichmentType, ProjectionOptions>) => WorkspacePath
  /** `false` for a projection with no file of its own: it is written only in an Index. */
  hasFile?: boolean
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
  const naming = toNamingStatics<EnrichmentType, ProjectionOptions>({
    toConfigName: args => config.toIdentifierName(args),
    toConfigPath: toExportPathOf(config)
  })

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
    static hasFile = config.toExportPath !== undefined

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

    /**
     * Inserts a projection of any kind, or a schema, for the file of this
     * projection: `context.insert` with that file as `destinationPath`.
     */
    insert: ProjectionInsert = toProjectionInsert(this)
  }
}
