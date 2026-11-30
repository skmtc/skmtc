import { toWebhookGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import type {
  InsertNormalizedModelArgs,
  InsertNormalizedModelOptions,
  InsertNormalizedModelReturn
} from '@/context/generateTypes.ts'
import { readProjectionOptions, type ProjectionOptionsRest } from '@/types/ProjectionOptions.ts'
import { toPeerInsertOptions, type PeerInsertOptions } from '@/types/InsertOptions.ts'
import type { OasWebhook } from '@/oas/webhook/Webhook.ts'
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
import type { OasOperationProjection } from '@/dsl/operation/oas/types.ts'
import type { RefParts } from '@/helpers/refFns.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasVoid } from '@/oas/void/Void.ts'
import type {
  WebhookProjectionConstructorArgs,
  ToWebhookEnrichmentsArgs,
  ToWebhookIdentifierNameArgs,
  ToWebhookExportPathArgs
} from '@/dsl/webhook/types.ts'
import type * as v from 'valibot'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import { parseEnrichmentUmbrella } from '@/enrichments/parseEnrichmentUmbrella.ts'

/**
 * Configuration for {@link toWebhookProjectionBase}.
 *
 * Sibling of `OasOperationProjectionBaseConfig` for the webhook subject.
 * Generic over the identifier-type shape `IdType`: a language veneer
 * parameterizes this config with its own `XxIdentifierType`
 * (`WebhookProjectionBaseConfig<E, KtIdentifierType>`) so `toIdentifierType`'s
 * return tightens to that language's `type` vocabulary — no recast.
 */
export type WebhookProjectionBaseConfig<
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
> = {
  id: string
  /** Pure: the cache-key name (the cache-check path runs this). */
  toIdentifierName: (args: ToWebhookIdentifierNameArgs<EnrichmentType, ProjectionOptions>) => string
  /**
   * Context-aware, overridable: the non-`name` parts of the identifier,
   * derived from the webhook. Runs only on cache-miss. Returns this
   * language's `XxIdentifierType` (`IdType`; the loose `type: string` by default).
   */
  toIdentifierType: (webhook: OasWebhook, context: GenerateContextType) => IdType
  toExportPath: (args: ToWebhookExportPathArgs<EnrichmentType, ProjectionOptions>) => string
  /**
   * Required composite schema for the `{ subject, generator, stack }`
   * enrichment umbrella. Required (not optional) is load-bearing: it is what
   * lets `static toEnrichments` parse cast-free. A no-enrichment generator
   * passes `emptyEnrichmentSchema`.
   */
  toEnrichmentSchema: () => v.GenericSchema<EnrichmentType>
  /**
   * Optional: compute the DEFAULT enrichment values for a webhook from its
   * schema — the seed the CMS persists and the user then edits (vs
   * {@link toEnrichments}, which READS already-authored values).
   */
  toEnrichmentDefaults?: (args: ToEnrichmentsArgs) => EnrichmentType | undefined
  /**
   * Family-level applicability predicate. Becomes a static `isSupported`
   * on the returned base class so other projections can probe it via the
   * webhook-reference protocol. When omitted, advertises support for every
   * webhook.
   */
  isSupported?: (args: { webhook: OasWebhook; context: GenerateContextType }) => boolean
}

type ToEnrichmentsArgs = {
  webhook: OasWebhook
  context: GenerateContextType
  /** Webhook variant whose enrichment should be resolved (see {@link Variant}) */
  variant: string
}

/**
 * What a webhook projection gets from its base class, on `this`.
 *
 * {@link toWebhookProjectionBase} returns the class. The types are named
 * because `deno doc` and JSR cannot show the members of a class that a
 * function returns.
 */
export interface WebhookProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends SnippetBase, ProjectionModelInserts, ProjectionOperationInserts {
  /** The projection's identifier, export path, variant and enrichments. */
  settings: ContentSettings<EnrichmentType>
  /** The webhook this projection is built for. */
  webhook: OasWebhook
  /** The caller's options. */
  options: ProjectionOptions
}

/**
 * The class that {@link toWebhookProjectionBase} returns: its statics, and a
 * constructor that gives a {@link WebhookProjectionInstance}.
 */
export interface WebhookProjectionBaseClass<
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
> {
  new (
    args: WebhookProjectionConstructorArgs<EnrichmentType, ProjectionOptions>
  ): WebhookProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: WebhookProjectionInstance<EnrichmentType, ProjectionOptions>
  /** The language of the base class. See {@link LangSnippetConstructor}. */
  lang: Lang
  /** The generator's id. */
  id: string
  type: 'webhook'
  /** The config's `toIdentifierName`. */
  toIdentifierName: (args: ToWebhookIdentifierNameArgs<EnrichmentType, ProjectionOptions>) => string
  /** The config's `toIdentifierType`. */
  toIdentifierType: (webhook: OasWebhook, context: GenerateContextType) => IdType
  /** The config's `toExportPath`. */
  toExportPath: (args: ToWebhookExportPathArgs<EnrichmentType, ProjectionOptions>) => string
  /** The webhook's enrichments, parsed with the config's `toEnrichmentSchema`. */
  toEnrichments: (args: ToWebhookEnrichmentsArgs) => EnrichmentType
  /** The config's `toEnrichmentDefaults`; `undefined` when it has none. */
  toEnrichmentDefaults: (args: ToWebhookEnrichmentsArgs) => EnrichmentType | undefined
  /** The config's `isSupported`; `true` for every webhook when it has none. */
  isSupported: (args: { webhook: OasWebhook; context: GenerateContextType }) => boolean
}

/**
 * Build a webhook projection base class from a per-generator config.
 *
 * Sibling of `toOasOperationProjectionBase`. The returned class extends
 * `base` — the generator's language snippet base — so the projection
 * hierarchy is language-bound at its root while core stays language-blind.
 * It exposes the generator's `id`, `toIdentifierName`, `toIdentifierType`,
 * `toExportPath`, `toEnrichments`, and `isSupported` statics, inherits the
 * static `lang` from the base, and injects the webhook `generatorKey`.
 *
 * Defines NO `register` / `registerInto` — those live in the language
 * package's projection-base veneer over this factory.
 */
export const toWebhookProjectionBase = <
  EnrichmentType = undefined,
  IdType extends IdentifierType = IdentifierType,
  ProjectionOptions = undefined
>(
  base: LangSnippetConstructor,
  config: WebhookProjectionBaseConfig<EnrichmentType, IdType, ProjectionOptions>
): WebhookProjectionBaseClass<EnrichmentType, IdType, ProjectionOptions> => {
  return class extends base {
    static id = config.id
    static type = 'webhook' as const

    static toIdentifierName = config.toIdentifierName.bind(config)
    static toIdentifierType = config.toIdentifierType.bind(config)
    static toExportPath = config.toExportPath.bind(config)

    static isSupported = config.isSupported ?? (() => true)

    static toEnrichments = ({ webhook, context, variant }: ToEnrichmentsArgs): EnrichmentType => {
      // The three enrichment scopes assembled into the umbrella a generator
      // reads off `this.settings.enrichments`. Subject is per-item
      // (`[id][name][method][variant]`) — the variant axis is core-owned, and
      // the engine has already asserted `'main'` exists; generator and stack
      // are run-constants (`[id][_generator]`, `[_stack]`). The required
      // composite schema parses the raw umbrella once — typed, cast-free.
      // The helper routes the reads through the recording accessor
      // (consumption audit) and reports schema-dropped keys.
      return parseEnrichmentUmbrella({
        context,
        generatorId: config.id,
        subjectSegments: [webhook.name, webhook.method, variant],
        schema: config.toEnrichmentSchema()
      })
    }

    /**
     * Derive the seed enrichment values for a webhook from its schema.
     * Returns `undefined` when the generator declares no
     * `toEnrichmentDefaults` — the common case.
     */
    static toEnrichmentDefaults = (args: ToEnrichmentsArgs): EnrichmentType | undefined =>
      config.toEnrichmentDefaults?.call(config, args)

    settings: ContentSettings<EnrichmentType>
    webhook: OasWebhook
    options: ProjectionOptions

    constructor(args: WebhookProjectionConstructorArgs<EnrichmentType, ProjectionOptions>) {
      super({
        context: args.context,
        generatorKey: toWebhookGeneratorKey({
          generatorId: config.id,
          webhook: args.webhook,
          variant: args.settings.variant ?? DEFAULT_VARIANT
        })
      })

      this.webhook = args.webhook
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
