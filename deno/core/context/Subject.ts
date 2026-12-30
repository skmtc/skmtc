import { toWrongEntryTypeMessage } from '@/context/toWrongEntryTypeMessage.ts'
import type { GeneratorEntry } from '@/types/GeneratorType.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import type { OasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import type { WebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import type { ModelEntry } from '@/dsl/model/toModelEntry.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasWebhook } from '@/oas/webhook/Webhook.ts'
import type { DeclaredProjection } from '@/dsl/DeclaredProjection.ts'
import type { Reach } from '@/parse/Reach.ts'
import type { OperationPlace } from '@/oas/document/documentSource.ts'
import { toModelKey, type RefParts } from '@/helpers/refFns.ts'
import type { RefName } from '@/types/RefName.ts'
import type { Method } from '@/types/Method.ts'
import type {
  IncludeModelRefs,
  IncludePaths,
  SkipModelRefs,
  SkipPaths
} from '@/types/Settings.ts'
import type {
  ModelSource,
  OasOperationSource,
  PreviewModule,
  WebhookSource
} from '@/types/Preview.ts'
import type { ToWorkspacePath, WorkspacePath } from '@/types/WorkspacePath.ts'

/** A generator entry, the run's context and one variant: what a subject is asked with. */
type AskArgs<EntryType> = {
  entry: EntryType
  context: GenerateContextType
  variant: string
}

type ToSourceArgs = {
  generatorId: string
  variant: string
}

type ToExportPathArgs = {
  projection: DeclaredProjection
  /** The entry of the projection's generator. */
  entry: GeneratorEntry<unknown>
  context: GenerateContextType
  /** What the projection's `toExportPath` gets to make its path. */
  toWorkspacePath: ToWorkspacePath
  variant: string
}

/**
 * What the file plan asks of a subject: where its enrichments are, the
 * file a projection gives it, and the models it can get to.
 */
export type PlannedSubject = {
  /** Its kind, which is the `type` of the entries and the projections that take it. */
  readonly type: DeclaredProjection['type']
  /** Where its enrichments are below a generator's id. A variant's name follows. */
  readonly enrichmentPath: string[]
  /** What a message calls it. */
  readonly label: string
  /**
   * The export path a declared projection gives it for one variant, as the
   * projection's statics say it. `undefined` for a projection of another kind.
   */
  toExportPath(args: ToExportPathArgs): WorkspacePath | undefined
  /**
   * The keys of the models it names: for a model, its own key; for any other
   * subject, the models its `$ref`s give (`Reach.namedByOperation`, `Reach.namedByWebhook`). It can get to
   * each of them, and to what each reaches.
   */
  toNamedModels(reach: Reach): readonly string[]
}

/**
 * One subject of a run: an OpenAPI operation, a webhook or a model. For the run, it holds how its kind differs from the others:
 * where its results and its enrichments are, what a message calls it, which
 * filter names it, and how an entry of its kind is called with it. The run
 * asks every kind the same questions, in the same order.
 *
 * @template EntryType - The generator entry of the subject's kind
 * @template Filter - One generator's `settings.include` or `settings.skip`
 *   filter for the kind; `never` for a kind that has none
 */
export type Subject<EntryType, Filter> = PlannedSubject & {
  /** Its frame or frames below the generator's in a trail, and so its place in `manifest.results`. */
  readonly trail: string | string[]
  // Function-typed properties, not methods: method parameters are checked
  // bivariantly, which would let an entry of one kind run subjects of another.
  isSupported: (args: AskArgs<EntryType>) => boolean
  /** Whether a filter of `settings.include` or `settings.skip` names this variant of it. */
  matches(filter: Filter | undefined, variant: string): boolean
  transform: (args: AskArgs<EntryType>) => void
  toPreviewModule: (args: AskArgs<EntryType>) => PreviewModule | undefined
  toSource(args: ToSourceArgs): OasOperationSource | WebhookSource | ModelSource
}

/** What builds an operation again from its place, and lets it go. */
export type OperationLoader = {
  /** The operation at `place` for its step, kept until {@link letGo}. */
  load(place: OperationPlace): OasOperation
  letGo(place: OperationPlace): void
  /** The operation at `place` while the file plan is built, or `undefined` once it is built. */
  toPlanned(place: OperationPlace): OasOperation | undefined
}

/**
 * An OpenAPI operation as a subject. Its results and enrichments are at `[path][method]`.
 *
 * It holds the operation it is constructed with. In a run that builds
 * operations on read, it lets that one go before the file plan is built,
 * and the plan reads an operation built again. In its step, the first read
 * builds its operation through the document, and it lets the operation go
 * when the step has run.
 */
export class OasOperationSubject implements Subject<OasOperationEntry, IncludePaths | SkipPaths> {
  readonly type = 'oasOperation'
  readonly path: string
  readonly method: Method
  trail: string[]
  enrichmentPath: string[]
  label: string
  #operation: OasOperation | undefined
  #loader: OperationLoader | undefined
  /** Whether its step runs now. */
  #inStep = false

  constructor(operation: OasOperation) {
    this.#operation = operation
    this.path = operation.path
    this.method = operation.method
    this.trail = [operation.path, operation.method]
    this.enrichmentPath = this.trail
    this.label = `${operation.method.toUpperCase()} ${operation.path}`
  }

  /**
   * Its operation. In a run that builds operations on read, only while the
   * file plan is built and while its step runs: the first read in the step
   * builds it.
   */
  get operation(): OasOperation {
    if (this.#operation === undefined && this.#inStep && this.#loader !== undefined) {
      this.#operation = this.#loader.load(this)
    }

    const operation = this.#operation ?? this.#loader?.toPlanned(this)

    if (operation === undefined) {
      throw new Error(`The operation of ${this.label} is read outside its step, after it was let go`)
    }

    return operation
  }

  /** Lets go of the operation it was constructed with: from now on, `loader` gives it. */
  buildOnRead(loader: OperationLoader): void {
    this.#loader = loader
    this.#operation = undefined
  }

  /** Its step starts. A step that never reads its operation, such as one with no generator, builds none. */
  startStep(): void {
    this.#inStep = true
  }

  /** Its step has run: it lets go of the operation the step built. */
  finishStep(): void {
    this.#inStep = false

    if (this.#loader !== undefined) {
      this.#loader.letGo(this)
      this.#operation = undefined
    }
  }

  isSupported({ entry, context, variant }: AskArgs<OasOperationEntry>): boolean {
    return (
      typeof entry.isSupported !== 'function' ||
      entry.isSupported({ operation: this.operation, context, variant })
    )
  }

  matches(filter: IncludePaths | SkipPaths | undefined, variant: string): boolean {
    return matchesPathFilter({ paths: filter, path: this.path, method: this.method, variant })
  }

  transform({ entry, context, variant }: AskArgs<OasOperationEntry>): void {
    entry.transform({ context, operation: this.operation, variant })
  }

  toPreviewModule({ entry, context, variant }: AskArgs<OasOperationEntry>): PreviewModule | undefined {
    return entry.toPreviewModule?.({ context, operation: this.operation, variant })
  }

  toExportPath({ context, projection, entry, toWorkspacePath, variant }: ToExportPathArgs): WorkspacePath | undefined {
    if (projection.type !== 'oasOperation') {
      return undefined
    }

    if (entry.type !== 'oasOperation') {
      throw new Error(toWrongEntryTypeMessage({ entry, projectionType: projection.type }))
    }

    const enrichments = entry.toEnrichments({ context, operation: this.operation, variant })

    return projection.toExportPath({ operation: this.operation, toWorkspacePath, enrichments, variant })
  }

  toNamedModels(reach: Reach): readonly string[] {
    return reach.namedByOperation(this)
  }

  toSource({ generatorId, variant }: ToSourceArgs): OasOperationSource {
    return toOasOperationSource({ operation: this.operation, generatorId, variant })
  }
}

/**
 * A 3.1 webhook as a subject. Its results are at `['webhook'][name][method]`
 * and its enrichments at `[name][method]`. A filter has the shape of an
 * operation's, with the webhook's name in the place of the path.
 */
export class WebhookSubject implements Subject<WebhookEntry, IncludePaths | SkipPaths> {
  readonly type = 'webhook'
  webhook: OasWebhook
  trail: string[]
  enrichmentPath: string[]
  label: string

  constructor(webhook: OasWebhook) {
    this.webhook = webhook
    this.trail = ['webhook', webhook.name, webhook.method]
    this.enrichmentPath = [webhook.name, webhook.method]
    this.label = `webhook '${webhook.name}' (${webhook.method.toUpperCase()})`
  }

  isSupported({ entry, context, variant }: AskArgs<WebhookEntry>): boolean {
    return (
      typeof entry.isSupported !== 'function' ||
      entry.isSupported({ webhook: this.webhook, context, variant })
    )
  }

  matches(filter: IncludePaths | SkipPaths | undefined, variant: string): boolean {
    const { name, method } = this.webhook

    return matchesPathFilter({ paths: filter, path: name, method, variant })
  }

  transform({ entry, context, variant }: AskArgs<WebhookEntry>): void {
    entry.transform({ context, webhook: this.webhook, variant })
  }

  toPreviewModule({ entry, context, variant }: AskArgs<WebhookEntry>): PreviewModule | undefined {
    return entry.toPreviewModule?.({ context, webhook: this.webhook, variant })
  }

  toExportPath({ context, projection, entry, toWorkspacePath, variant }: ToExportPathArgs): WorkspacePath | undefined {
    if (projection.type !== 'webhook') {
      return undefined
    }

    if (entry.type !== 'webhook') {
      throw new Error(toWrongEntryTypeMessage({ entry, projectionType: projection.type }))
    }

    const enrichments = entry.toEnrichments({ context, webhook: this.webhook, variant })

    return projection.toExportPath({ webhook: this.webhook, toWorkspacePath, enrichments, variant })
  }

  toNamedModels(reach: Reach): readonly string[] {
    return reach.namedByWebhook(this.webhook)
  }

  toSource({ generatorId, variant }: ToSourceArgs): WebhookSource {
    return toWebhookSource({ webhook: this.webhook, generatorId, variant })
  }
}

/**
 * A model as a subject. Its results and enrichments are at its model key
 * (`toModelKey`): the `refName` of a component, the whole pointer of any
 * other model. The run makes one for each schema component of either
 * protocol; the file plan also makes one for a model that is no component,
 * which a `$ref` to a place inside a schema gives.
 */
export class ModelSubject implements Subject<ModelEntry, IncludeModelRefs | SkipModelRefs> {
  readonly type = 'model'
  refName: RefName
  ref: RefParts
  trail: string
  enrichmentPath: string[]
  label: string

  constructor(ref: RefParts) {
    this.refName = ref.refName
    this.ref = ref
    const key = toModelKey(ref)

    this.trail = key
    this.enrichmentPath = [key]
    this.label = key
  }

  isSupported({ entry, context, variant }: AskArgs<ModelEntry>): boolean {
    return (
      typeof entry.isSupported !== 'function' ||
      entry.isSupported({ ref: this.ref, context, variant })
    )
  }

  matches(filter: IncludeModelRefs | SkipModelRefs | undefined, variant: string): boolean {
    return matchesRefFilter({ refs: filter, refName: this.refName, variant })
  }

  transform({ entry, context, variant }: AskArgs<ModelEntry>): void {
    entry.transform({ context, ref: this.ref, variant })
  }

  toPreviewModule({ entry, context, variant }: AskArgs<ModelEntry>): PreviewModule | undefined {
    return entry.toPreviewModule?.({ context, ref: this.ref, variant })
  }

  toExportPath({ context, projection, entry, toWorkspacePath, variant }: ToExportPathArgs): WorkspacePath | undefined {
    if (projection.type !== 'model') {
      return undefined
    }

    if (entry.type !== 'model') {
      throw new Error(toWrongEntryTypeMessage({ entry, projectionType: projection.type }))
    }

    const enrichments = entry.toEnrichments({ context, ref: this.ref, variant })

    return projection.toExportPath({ ref: this.ref, toWorkspacePath, enrichments, variant })
  }

  toNamedModels(): readonly string[] {
    return [toModelKey(this.ref)]
  }

  toSource({ generatorId, variant }: ToSourceArgs): ModelSource {
    return toModelSource({ refName: this.refName, generatorId, variant })
  }
}

type ToNamedVariantsArgs = {
  paths: SkipPaths | IncludePaths | undefined
  path: string
  method: Method
}

/**
 * The variants that an operation-shaped skip or include entry names for a
 * `(path, method)`: an empty list is every variant. `undefined` when the
 * entry does not name the `(path, method)`, or when there is no entry.
 */
export const toNamedVariants = ({
  paths,
  path,
  method
}: ToNamedVariantsArgs): readonly string[] | undefined => paths?.[path]?.[method]

type MatchesPathFilterArgs = ToNamedVariantsArgs & {
  variant: string
}

/**
 * Match a `(path, method, variant)` tuple against an operation-shaped
 * skip or include entry. Shared by both arms because skip and include
 * have the same matching rules; only the engine's interpretation of
 * the result differs (skip = deny, include = allow).
 *
 * Returns `false` when:
 * - `paths` is `undefined` (no filter applies)
 * - the `path` isn't keyed in the entry
 * - the `method` isn't present in the inner record
 *
 * Returns `true` when:
 * - the method's variant array is empty (matches every variant)
 * - the method's variant array contains `variant`
 */
const matchesPathFilter = ({ variant, ...named }: MatchesPathFilterArgs): boolean => {
  const variants = toNamedVariants(named)

  return variants !== undefined && (variants.length === 0 || variants.includes(variant))
}

type MatchesRefFilterArgs = {
  refs: SkipModelRefs | IncludeModelRefs | undefined
  refName: string
  variant: string
}

/**
 * Match a `(refName, variant)` tuple against a model-shaped skip or
 * include entry. Sibling to {@link matchesPathFilter} — both arms
 * share matching rules; only the engine's interpretation of the
 * result differs (skip = deny, include = allow).
 *
 * Returns `false` when:
 * - `refs` is `undefined` (no filter applies)
 * - the `refName` isn't keyed in the entry
 *
 * Returns `true` when:
 * - the refName's variant array is empty (matches every variant)
 * - the refName's variant array contains `variant`
 */
const matchesRefFilter = ({ refs, refName, variant }: MatchesRefFilterArgs): boolean => {
  if (!refs) {
    return false
  }

  const variants = refs[refName]
  if (variants === undefined) {
    return false
  }

  if (variants.length === 0) {
    return true
  }

  return variants.includes(variant)
}

type ToOasOperationSourceArgs = {
  operation: OasOperation
  generatorId: string
  /** Operation variant the artifact was emitted for (see {@link Variant}) */
  variant: string
}

/**
 * Creates an OasOperationSource from an operation, generator ID, and variant.
 *
 * Transforms operation and generator information into a source descriptor
 * that can be used for tracking operation origins in the generation pipeline.
 *
 * @param args - Arguments containing operation, generator ID, and variant
 * @returns OasOperationSource descriptor for the operation
 */
export const toOasOperationSource = ({
  operation,
  generatorId,
  variant
}: ToOasOperationSourceArgs): OasOperationSource => ({
  type: 'oasOperation',
  generatorId,
  operationPath: operation.path,
  operationMethod: operation.method,
  variant
})

type ToWebhookSourceArgs = {
  webhook: OasWebhook
  generatorId: string
  /** Webhook variant the artifact was emitted for (see {@link Variant}) */
  variant: string
}

/**
 * Creates a {@link WebhookSource} from a webhook, generator ID, and variant.
 * Sibling of {@link toOasOperationSource} for the 3.1 webhook subject.
 */
export const toWebhookSource = ({
  webhook,
  generatorId,
  variant
}: ToWebhookSourceArgs): WebhookSource => ({
  type: 'webhook',
  generatorId,
  webhookName: webhook.name,
  webhookMethod: webhook.method,
  variant
})

type ToModelSourceArgs = {
  refName: RefName
  generatorId: string
  /** Model variant the artifact was emitted for (see {@link Variant}) */
  variant: string
}

/**
 * Creates a ModelSource from a reference name, generator ID, and variant.
 *
 * Transforms model reference and generator information into a source descriptor
 * that can be used for tracking model origins in the generation pipeline.
 *
 * @param args - Arguments containing reference name, generator ID, and variant
 * @returns ModelSource descriptor for the model
 */
export const toModelSource = ({
  refName,
  generatorId,
  variant
}: ToModelSourceArgs): ModelSource => ({
  type: 'model',
  generatorId,
  refName,
  variant
})
