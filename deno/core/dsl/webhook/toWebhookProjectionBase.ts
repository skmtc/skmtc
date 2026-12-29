import { toProjectionInsert } from '@/dsl/toProjectionInsert.ts'
import type { ProjectionInsert } from '@/dsl/toProjectionInsert.ts'
import { toWebhookGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import { readProjectionOptions } from '@/types/ProjectionOptions.ts'
import type { OasWebhook } from '@/oas/webhook/Webhook.ts'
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
  WebhookProjectionConstructorArgs,
  ToWebhookEnrichmentsArgs,
  ToWebhookIdentifierNameArgs,
  ToWebhookExportPathArgs
} from '@/dsl/webhook/types.ts'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import type { WorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'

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
  toExportPath: (args: ToWebhookExportPathArgs<EnrichmentType, ProjectionOptions>) => WorkspacePath
  /**
   * Optional: compute the DEFAULT enrichment values for a webhook from its
   * schema — the seed the CMS persists and the user then edits (vs
   * the entry's `toEnrichments`, which READS already-authored values).
   */
  toEnrichmentDefaults?: (args: ToEnrichmentsArgs) => EnrichmentType | undefined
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
  extends SnippetBase, ProjectionInserts {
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
  toExportPath: (args: ToWebhookExportPathArgs<EnrichmentType, ProjectionOptions>) => WorkspacePath
  /** Calls the config's `toEnrichmentDefaults`; returns `undefined` when it has none. */
  toEnrichmentDefaults: (args: ToWebhookEnrichmentsArgs) => EnrichmentType | undefined
}

/**
 * Build a webhook projection base class from a per-generator config.
 *
 * Sibling of `toOasOperationProjectionBase`. The returned class extends
 * `base` — the generator's language snippet base — so the projection
 * hierarchy is language-bound at its root while core stays language-blind.
 * It exposes the generator's `id`, `toIdentifierName`, `toIdentifierType`,
 * and `toExportPath` statics, inherits the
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

    /**
     * Inserts a projection of any kind, or a schema, for the file of this
     * projection: `context.insert` with that file as `destinationPath`.
     */
    insert: ProjectionInsert = toProjectionInsert(this)
  }
}
