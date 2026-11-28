import type { WebhookProjection } from './types.ts'
import type { OasWebhook } from '@/oas/webhook/Webhook.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { WorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import type { FileBase } from '@/dsl/FileBase.ts'
import {
  ensureFile,
  findDefinitionAt,
  toImportDestination,
  toImportFile
} from '@/dsl/driverFiles.ts'
import type { DefinitionBase } from '@/dsl/Definition.ts'
import type { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { GeneratedDefinition } from '@/dsl/GeneratedValue.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import { toWebhookGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { GenerateContextType, InsertWebhookArgs } from '@/context/generateTypes.ts'
import { DEFAULT_VARIANT } from '@/types/Variant.ts'
import { readProjectionOptions, toValueOptions } from '@/types/ProjectionOptions.ts'
import { isDeepEqual } from '@/helpers/isDeepEqual.ts'

/**
 * The `insertWebhook` call plus the context. The Driver defaults `variant`
 * to `'main'` and `noExport` to `false`, and reads the caller's options
 * once for the identity statics and the constructor.
 */
type CreateWebhookArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = InsertWebhookArgs<V, EnrichmentType, ProjectionOptions> & {
  context: GenerateContextType
}

type ApplyArgs = {
  destinationPath?: string
}

type GetDefinitionArgs = {
  identifier: IdentifierBase
  exportPath: WorkspacePath
}

/**
 * Driver for the webhook insertion lifecycle.
 *
 * Sibling of `OasOperationDriver`. Resolves the projection's identifier and
 * export path, looks up an existing `Definition` in the target file,
 * instantiates the projection (constructing its value) when no cache hit
 * exists, registers the new definition, and stitches an import into
 * `destinationPath` if it differs from the projection's `exportPath`.
 */
export class WebhookDriver<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> {
  context: GenerateContextType
  projection: WebhookProjection<V, EnrichmentType, ProjectionOptions>
  webhook: OasWebhook
  settings: ContentSettings<EnrichmentType>
  destinationPath?: string
  definition: GeneratedDefinition<V>
  noExport: boolean
  variant: string
  /** The caller's options, as passed to `insertWebhook`. */
  options: ProjectionOptions

  constructor(args: CreateWebhookArgs<V, EnrichmentType, ProjectionOptions>) {
    const {
      context,
      projection,
      webhook,
      destinationPath,
      noExport = false,
      variant = DEFAULT_VARIANT
    } = args

    this.context = context
    this.projection = projection
    this.webhook = webhook
    this.destinationPath = destinationPath
    this.noExport = noExport
    this.variant = variant
    this.options = readProjectionOptions<ProjectionOptions>(args)

    assertPeerVariantExists({
      context,
      generatorId: projection.id,
      webhook,
      variant
    })

    assertPeerSupported({ context, projection, webhook, variant })

    this.settings = this.context.toWebhookContentSettings({
      webhook,
      projection,
      variant,
      options: this.options
    })

    this.definition = this.apply({ destinationPath })
  }

  private apply({ destinationPath }: ApplyArgs = {}): GeneratedDefinition<V> {
    const { identifier, exportPath } = this.settings

    const definition = this.getDefinition({ identifier, exportPath })

    const importInto = toImportDestination({ context: this.context, exportPath, destinationPath })

    if (importInto !== undefined) {
      // Cross-file import of the peer's identifier from its export path.
      this.context.register({
        imports: [this.projection.lang.toImport({ identifier, module: exportPath })],
        destinationPath: toImportFile({
          context: this.context,
          lang: this.projection.lang,
          destination: importInto
        }).path
      })
    }

    return definition
  }

  /**
   * Ensure the file at `path` exists, creating it on first write through the
   * projection's language. Returns the file.
   */
  private ensureFile(path: WorkspacePath): FileBase {
    return ensureFile({ context: this.context, lang: this.projection.lang, path })
  }

  private getDefinition({ identifier, exportPath }: GetDefinitionArgs): DefinitionBase<V> {
    const cachedDefinition = findDefinitionAt({
      context: this.context,
      name: identifier.name,
      exportPath
    })

    if (this.affirmDefinition<V>(cachedDefinition, exportPath)) {
      return cachedDefinition
    }

    const value = new this.projection({
      context: this.context,
      webhook: this.webhook,
      settings: this.settings,
      options: this.options
    })

    const definition = this.projection.lang.toDefinition({
      context: this.context,
      identifier,
      value,
      noExport: this.noExport
    })

    this.ensureFile(exportPath)
    this.context.register({
      definitions: [definition],
      destinationPath: exportPath
    })

    return definition
  }

  private affirmDefinition<V extends GeneratedValue>(
    definition: DefinitionBase | undefined,
    exportPath: WorkspacePath
  ): definition is DefinitionBase<V> {
    if (!definition) {
      return false
    }

    const currentKey = toWebhookGeneratorKey({
      generatorId: this.projection.id,
      webhook: this.webhook,
      variant: this.settings.variant
    })

    if (currentKey !== definition.generatorKey) {
      throw new Error(
        `Registered definition mismatch: '${definition.identifier.name}' in file '${exportPath}'. Cached key '${definition.generatorKey}' does not match new key '${currentKey}'`
      )
    }

    if (!(definition.value instanceof this.projection)) {
      return false
    }

    // Options are identity, like the variant, but cannot ride the key: a hit
    // is checked against the options its value was built with.
    const cachedOptions = toValueOptions(definition.value)

    if (!isDeepEqual(cachedOptions, this.options)) {
      throw new Error(
        `Registered definition mismatch: '${definition.identifier.name}' in file '${exportPath}'. Cached options ${JSON.stringify(cachedOptions)} do not match new options ${JSON.stringify(this.options)}. Fold options into toIdentifierName.`
      )
    }

    return true
  }
}

type AssertPeerVariantExistsArgs = {
  context: GenerateContextType
  generatorId: string
  webhook: OasWebhook
  variant: string
}

/**
 * Guard the peer-variant-mismatch invariant (sibling of the operation
 * Driver's). `'main'` is universally safe; any other variant must be
 * declared in the peer's enrichment block at `[generatorId][name][method]`.
 */
const assertPeerVariantExists = ({
  context,
  generatorId,
  webhook,
  variant
}: AssertPeerVariantExistsArgs): void => {
  if (variant === DEFAULT_VARIANT) {
    return
  }

  const webhookEnrichments: unknown = context.readEnrichment([
    generatorId,
    webhook.name,
    webhook.method
  ])

  const webhookLabel = `webhook '${webhook.name}' (${webhook.method.toUpperCase()})`

  if (webhookEnrichments === null || webhookEnrichments === undefined) {
    throw new Error(
      `[${generatorId}] Cannot insert variant '${variant}' for ${webhookLabel} — ` +
        `peer has no enrichments configured. Only '${DEFAULT_VARIANT}' is permitted.`
    )
  }

  if (typeof webhookEnrichments !== 'object' || Array.isArray(webhookEnrichments)) {
    throw new Error(
      `[${generatorId}] Cannot insert variant '${variant}' for ${webhookLabel} — ` +
        `peer enrichment is not a variant record.`
    )
  }

  if (!(variant in webhookEnrichments)) {
    const available = Object.keys(webhookEnrichments).join(', ')
    throw new Error(
      `[${generatorId}] Cannot insert variant '${variant}' for ${webhookLabel}. ` +
        `Available variants: ${available}.`
    )
  }
}

type AssertPeerSupportedArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  context: GenerateContextType
  projection: WebhookProjection<V, EnrichmentType, ProjectionOptions>
  webhook: OasWebhook
  variant: string
}

/**
 * Guard the peer-capability invariant (sibling of the operation Driver's).
 * A peer that declares a webhook unsupported throws here; the throw unwinds
 * into `GenerateContext`'s per-item `try/catch`, recording the calling
 * generator's item as `error` while the run continues. A peer with no static
 * `isSupported` supports every webhook.
 */
const assertPeerSupported = <
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>({
  context,
  projection,
  webhook,
  variant
}: AssertPeerSupportedArgs<V, EnrichmentType, ProjectionOptions>): void => {
  const isSupported = projection.isSupported ?? (() => true)

  if (!isSupported({ webhook, context, variant })) {
    const webhookLabel = `webhook '${webhook.name}' (${webhook.method.toUpperCase()})`
    throw new Error(
      `[${projection.id}] Cannot insert ${webhookLabel} — peer generator ` +
        `does not support this webhook (isSupported returned false).`
    )
  }
}
