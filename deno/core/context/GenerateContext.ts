import { Maybe, nothing } from '@/dsl/Nothing.ts'
import { toSubjectRef } from '@/oas/document/extractedSchemas.ts'
import {
  applyGeneratedSuffixToWorkspacePath,
  normalizeWorkspacePath
} from '@/helpers/normalizeWorkspacePath.ts'
import type { ToWorkspacePath, WorkspacePath } from '@/types/WorkspacePath.ts'
import { setOwn, toOwnChild } from '@/helpers/ownKeys.ts'
import type { DefinitionBase } from '@/dsl/Definition.ts'
import type { PendingDefinition } from '@/dsl/PendingDefinition.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasDocument } from '@/oas/document/Document.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import {
  isDefaultRefPath,
  fromModelKey,
  isRemoteRefPath,
  toModelKey,
  toRefPointer,
  toSchemaComponentRef,
  type RefParts
} from '@/helpers/refFns.ts'
import type { ComponentsEntry } from '@/oas/components/Components.ts'
import type { SkmtcParsedDocument } from '@/types/SkmtcDocument.ts'
import type { SupportedSubjects } from '@/types/SupportedSubjects.ts'
import type {
  EnrichmentDefaults,
  EnrichmentDefaultsLeaf,
  ModelEnrichmentDefaults,
  OperationEnrichmentDefaults,
  WebhookEnrichmentDefaults
} from '@/types/EnrichmentDefaults.ts'
import { runToEnd } from '@/run/runToEnd.ts'
import type {
  ArtifactStep,
  BuildModelSettingsArgs,
  GenerateContextType,
  GenerateResult,
  ClaimInlineNameArgs,
  IndexTarget,
  AnyInsertArgs,
  InsertModelArgs,
  InsertOasOperationArgs,
  InsertParamsArgs,
  InsertOperationArgs,
  InsertWebhookArgs,
  InsertSchemaArgs,
  InsertedSchema,
  FindDefinitionArgs,
  ContextRegisterArgs,
  RegisterJsonArgs,
  RegisterMarkdownArgs,
  ParseEnrichmentsArgs,
  ToOasOperationSettingsFields,
  ToOperationSettingsArgs,
  ToWebhookSettingsArgs
} from './generateTypes.ts'
import type {
  ClientSettings,
  IncludeModelRefs,
  IncludePaths,
  RunSettings,
  SkipModelRefs,
  SkipPaths
} from '@/types/Settings.ts'
import { toRunSettings } from '@/types/Settings.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import { isMethod, type Method } from '@/types/Method.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import { OasOperationDriver } from '@/dsl/operation/oas/OasOperationDriver.ts'
import { WebhookDriver } from '@/dsl/webhook/WebhookDriver.ts'
import { ModelDriver } from '@/dsl/model/ModelDriver.ts'
import { readProjectionOptions } from '@/types/ProjectionOptions.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import { ContentSettings } from '@/dsl/ContentSettings.ts'
import { DEFAULT_VARIANT, toWrongVariantNames, variantNameRule } from '@/types/Variant.ts'
import { toVariantList } from '@/helpers/toVariantList.ts'
import {
  ModelSubject,
  OasOperationSubject,
  toNamedVariants,
  WebhookSubject,
  type PlannedSubject,
  type Subject
} from '@/context/Subject.ts'
import { FilePlan } from '@/context/FilePlan.ts'
import { BuiltOnRead } from '@/context/BuiltOnRead.ts'
import { FoldedPaths, toFoldedPath } from '@/helpers/FoldedPaths.ts'
import {
  DUPLICATE_NAME_FIX,
  FILE_SCOPE,
  INLINE_CLAIMANT,
  NameClaims,
  type NameCandidate,
  type NameSlot
} from '@/context/NameClaims.ts'
import type { ParseIssue } from '@/context/ParseIssue.ts'
import { toIssuePlace, type IssuePlace } from '@/context/toIssuePlace.ts'
import {
  isNamedModelProjection,
  isNamedOperationProjection,
  whileGenerating,
  withBaseNames,
  type ModelNameArgs,
  type NamedModelProjection,
  type NamedOperationProjection,
  type OperationNameArgs
} from '@/dsl/activeRun.ts'
import { toModelGeneratorKey, toOasOperationGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { Reach } from '@/parse/Reach.ts'

export {
  toModelSource,
  toOasOperationSource,
  toWebhookSource
} from '@/context/Subject.ts'
import { getPath } from '@/helpers/getPath.ts'
import type { RefName } from '@/types/RefName.ts'
import type * as log from '@std/log'
import type { Logger } from '@/types/Logger.ts'
import type { ResultType } from '@/types/Results.ts'
import type { StackTrail } from './StackTrail.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { SchemaToValueFn, SchemaType } from '@/types/TypeSystem.ts'
import { Inserted } from '@/dsl/Inserted.ts'
import type { CaptureChannel, CaptureSink } from '@/anchors/CaptureSink.ts'
import { CodeFileBase } from '@/dsl/CodeFileBase.ts'
import { findStep, isIndex, toIndexPathText, toMemberImportPath } from '@/dsl/Index.ts'
import type {
  ParamsProjection,
  ParamsProjectionInstance,
  ParamsProjectionStatics
} from '@/dsl/toParamsProjectionBase.ts'
import type { IdentifierPath, Index, IndexPath } from '@/dsl/Index.ts'
import { ensureFile, findDefinitionAt, toImportDestination, toImportFile } from '@/dsl/driverFiles.ts'
import { isDeepEqual } from '@/helpers/isDeepEqual.ts'
import { toIndexGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { FileBase } from '@/dsl/FileBase.ts'
import { JsonFile } from '@/dsl/JsonFile.ts'
import { MarkdownFile } from '@/dsl/MarkdownFile.ts'
import invariant from 'tiny-invariant'
import type { GeneratorEntry, GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import { GENERATOR_ENRICHMENT_KEY, STACK_ENRICHMENT_KEY } from '@/types/Enrichments.ts'
import type { OasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toCountPhrase } from '@/helpers/toCountPhrase.ts'
import type {
  OasOperationSource,
  WebhookSource,
  ModelSource,
  Preview,
  PreviewModule
} from '@/types/Preview.ts'
import type { OasVoid } from '@/oas/void/Void.ts'
import type { ToGeneratorKeyArgs } from '@/dsl/operation/oas/types.ts'
import type { Lang } from '@/dsl/Lang.ts'
import { findUnknownKeys } from '@/enrichments/findUnknownKeys.ts'
import { parseEnrichmentValue } from '@/enrichments/parseEnrichmentValue.ts'
import { toWrongEntryTypeMessage } from '@/context/toWrongEntryTypeMessage.ts'
import { EnrichmentAudit, hasVariantEnrichment } from '@/enrichments/EnrichmentAudit.ts'
import { toSerializedError } from '@/types/SerializedError.ts'
import { GenerationFailure, type FailedItem } from '@/context/toGenerationFailure.ts'
import { formatEnrichmentPath, type EnrichmentWarning } from '@/enrichments/EnrichmentWarning.ts'

type ConstructorArgs = {
  /**
   * Source document for generation, wrapped in {@link SkmtcParsedDocument}.
   * `document.value` is the `OasDocument`.
   */
  document: SkmtcParsedDocument
  settings: ClientSettings | undefined
  logger: log.Logger
  captureCurrentResult: (result: ResultType, stackTrail: StackTrail) => void
  toGeneratorConfigMap: <EnrichmentType = undefined>() => GeneratorsMapContainer<EnrichmentType>
  /**
   * Shared attribution capture channel — the slot `RenderContext` flips to
   * open/close the capture interval. Snippets read it through this
   * context's {@link GenerateContext.captureSink}. Optional: when omitted
   * (tests, capture-less runs) `captureSink` is always `undefined` and
   * `capturesRender` is false, so no snippet installs a `toString` wrapper.
   */
  captureChannel?: CaptureChannel
  /**
   * Whether each generator logs an INFO line after it ran. Defaults to
   * `false`; `CoreContext` turns it on when the run keeps INFO lines.
   */
  logsGeneratorLines?: boolean
}

/** What one generator did with its subjects, one count per subject variant. */
type SubjectCounts = {
  /** Every subject variant the generator was offered. */
  offered: number
  /** The ones that were not unsupported and not skipped: their transform ran, or they failed before it. */
  transformed: number
  /** The ones that threw. */
  failed: number
}

/** What a run needs to give each file to its host when the file is complete. */
type FileRelease = {
  /** What each subject of the document reaches, from the parse of it. */
  reach: Reach
  /**
   * Called with a file when no subject left to run holds it. It yields the
   * file to the host, and the run stops there until the host asks for the
   * next step. The context then lets the file go.
   */
  onFile: (path: WorkspacePath, file: FileBase) => Generator<ArtifactStep, void, void>
}

/** What {@link GenerateContext} runs subject by subject: the steps that are left, last step first, and what each one needs. */
type PlannedSteps = {
  pending: Step[]
  builtOnRead: BuiltOnRead | undefined
  plan: FilePlan
}

/** One generator in a run that goes subject by subject: what a run generator by generator keeps in its loop. */
type GeneratorRun<EntryType, Filter> = {
  entry: EntryType
  trail: StackTrail
  filters: SubjectFilters<Filter>
  counts: SubjectCounts
  milliseconds: number
  files: number
}

/** One subject of a run that goes subject by subject, and the run of every generator of its kind for it. */
type Step = {
  subject: PlannedSubject
  run: () => void
}

type ToFilePlanArgs = {
  /** The subjects of the run, of each kind. */
  subjects: readonly PlannedSubject[]
  reach: Reach
}

/** One generator's `settings.include` and `settings.skip` filters for subjects of one kind. */
type SubjectFilters<Filter> = {
  /** With an include filter, the generator runs only the subjects it names. */
  include: Filter | undefined
  skip: Filter | undefined
}

/** How to keep a generator in the stack and stop it from taking every subject. */
const SKIP_HINT =
  `To keep a generator from generating for every subject, name it in settings.skip: ` +
  `its entry stays in the stack, and only what another generator inserts is generated.`

type AssertInsertSupportedArgs = {
  generatorId: string
  /** The answer of the entry's `isSupported`. An entry with none supports each subject. */
  isSupported: boolean | undefined
  /** The subject, as a message names it. */
  subject: string
  variant: string
}

/**
 * An insert is held to the `isSupported` of the projection's generator, as
 * the run is before `transform`. A generator thus renders only the subjects
 * that it says it can render, whoever asks.
 */
const assertInsertSupported = ({
  generatorId,
  isSupported = true,
  subject,
  variant
}: AssertInsertSupportedArgs): void => {
  if (isSupported) return

  throw new Error(
    `Insert of a projection of '${generatorId}' for ${subject} (variant '${variant}'): the ` +
      `isSupported of '${generatorId}' rejects this subject. Insert it only for a subject that ` +
      `'${generatorId}' supports, or make its isSupported accept the subject.`
  )
}

/** What an insert says when no entry in the stack has the id of its projection. */
const toMissingEntryMessage = (generatorId: string, stackIds: string[]): string =>
  `No entry in the stack has the id '${generatorId}'. The engine reads the enrichments of a ` +
  `generator with the schema of its entry. Either the generator is not in the stack: add it. Or a ` +
  `projection base and its entry state different ids: make them the same. ` +
  `In the stack: ${stackIds.length > 0 ? stackIds.join(', ') : 'no generator'}. ${SKIP_HINT}`

/** What a run says, before it starts, when its entries declare generators that are not in the stack. */
const toMissingGeneratorsMessage = (missing: string[]): string =>
  `A generator in the stack inserts definitions of ${missing.length} generator(s) that are ` +
  `not in the stack: ${missing.join(', ')}. Add each one to the stack. ${SKIP_HINT}`

/**
 * Where a generator's kind comes in a run: the model generators, then the
 * operation generators, then the webhook generators.
 */
const toKindRank = ({ type }: GeneratorEntry): number => {
  switch (type) {
    case 'model':
      return 0
    case 'oasOperation':
      return 1
    case 'webhook':
      return 2
    default: {
      const _exhaustive: never = type
      throw new Error(`Invalid generator type: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

/** The name and the export path of one definition in the run. */
type RunIdentity = {
  name: string
  exportPath: WorkspacePath
  /** The counter of the name, when it has one. An inline definition of the definition gets it too. */
  counter?: number
  /** The definition's generator key, the one that has what it asked for, and what that is. Only on a name with a counter. */
  counted?: { claimant: string; heldBy: string; clash: string }
}

/** A projection class as the run reads its language and its generator. */
type NamingProjection = { id: string; lang: Lang }

/** A definition as its generator names it, before the run gives it its name. */
type BaseIdentity = {
  /** The key of the subject and the variant, in the projection class. */
  key: string
  name: string
  /** The export path for `name`. */
  exportPath: WorkspacePath
  /** The definition's generator key. */
  claimant: string
  projection: NamingProjection
  /** The names of the Indexes that lead to the definition. None for a definition of the file. */
  indexNames: string[]
  /** The export path as the generator gives it for a name: the one it asks for, when `name` is `undefined`. */
  toPath: (name: string | undefined) => WorkspacePath
}

/** A definition and the projection class the run keeps its name by. */
type NamedBase = { projection: object; base: BaseIdentity }

/** The definition that a Driver builds now: its name in the run, and the counter of that name. */
type BuildingDefinition = { name: string; counter: number | undefined }

/** A name a definition can get, and the file it then has. */
type RunCandidate = NameCandidate & { exportPath: WorkspacePath }

type CandidatePlace = { name: string; exportPath: WorkspacePath }

type ToModelBaseArgs = {
  projection: NamedModelProjection
  ref: RefParts
  variant: string
  /** The name as the generator gives it. */
  toName: () => string
  /** The export path as the generator gives it for a name. */
  toPath: (name: string | undefined) => WorkspacePath
}

type ToModelIdentityArgs = ToModelBaseArgs & {
  /** The caller's options. A name with options is not kept. */
  options: unknown
}

/** An operation projection class as the run names its operations: its Index and its key too. */
type KeyedOperationProjection = NamedOperationProjection & {
  hasFile?: boolean
  toGeneratorKey?(args: ToGeneratorKeyArgs<unknown>): string
}

/** What `#holdInIndex` gets: a definition with a file of its own, and the Index that it was inserted into. */
type HoldInIndexArgs = {
  index: IndexTarget | undefined
  destinationPath: WorkspacePath | undefined
  definition: DefinitionBase
  exportPath: WorkspacePath
  lang: Lang
}

/** The Index that holds a definition with no file of its own: its file, and the Indexes that lead to the definition. */
type IndexPlace = { exportPath: WorkspacePath; indexPath: IdentifierPath }

type ToOperationIdentityArgs = {
  projection: KeyedOperationProjection
  operation: OasOperation
  variant: string
  enrichments: unknown
  /** Where the definition is, for a projection with no file of its own. */
  place?: IndexPlace
  /** The caller's options. A name with options is not kept. */
  options: unknown
}

/** An operation projection class whose operations the run names, with the entry of its generator. */
type OperationNaming = {
  projection: KeyedOperationProjection
  entry: OasOperationEntry<unknown>
  /** The operations that `settings.include` and `settings.skip` name for the generator. */
  filters: SubjectFilters<IncludePaths | SkipPaths>
}

type ToIdentityArgs = {
  projection: object
  /** The key the run keeps the identity by, or `undefined` for one it does not keep. */
  key: string | undefined
  /** Names each definition of the projection that the document lists. */
  nameAll: () => void
  toBase: () => BaseIdentity
}

/** The key of a model and a variant. Each part can hold any character: the lengths keep them apart. */
const toModelIdentityKey = ({ ref, variant }: { ref: RefParts; variant: string }): string =>
  `${ref.refPath.length}:${ref.refName.length}:${ref.refPath}${ref.refName}${variant}`

type ToOperationIdentityKeyArgs = {
  operation: OasOperation
  variant: string
  /** Where the definition is, for a projection with no file of its own. */
  place?: IndexPlace
}

/**
 * The key of an operation and a variant, and of the Index that it is in:
 * an operation in two Indexes has a name in each. A method has no character
 * that a length must keep apart.
 */
const toOperationIdentityKey = ({ operation, variant, place }: ToOperationIdentityKeyArgs): string => {
  const key = `${operation.path.length}:${operation.method}:${operation.path}${variant}`

  return place === undefined
    ? key
    : JSON.stringify([key, place.exportPath, ...place.indexPath.map(identifier => identifier.declarationKey())])
}

type MadeBy<V extends ParamsProjectionInstance<Params> & GeneratedValue, Params> = {
  projection: ParamsProjection<V, Params>
  settings: ContentSettings
}

/**
 * Whether a definition that is there already is the one this projection
 * made. The definition is an argument of its own: a type guard cannot name a
 * property of an object argument.
 */
const isParamsDefinition = <V extends ParamsProjectionInstance<Params> & GeneratedValue, Params>(
  definition: DefinitionBase,
  { projection, settings }: MadeBy<V, Params>
): definition is DefinitionBase<V> =>
  definition.value instanceof projection && definition.generatorKey === projection.toGeneratorKey({ settings })

/** What two definitions both asked for, for the message of the warning. */
const toClashText = (slot: NameSlot, base: BaseIdentity): string =>
  slot.scope === FILE_SCOPE
    ? `the file '${base.exportPath}'`
    : `the name '${slot.name}' in '${slot.scope}'`

/** The settings of a definition that a Driver builds: its name in the run, and its counter. */
type BuildingSettings = { identifier: { name: string }; counter?: number }

/**
 * The name an inline definition asks for: `name`, with the counter of the
 * definition that is built now when it has one. A name that holds the name
 * of that definition (in any case) has the counter already.
 */
const toInlineAsked = (name: string, building: BuildingDefinition | undefined): string =>
  building?.counter === undefined || name.toLowerCase().includes(building.name.toLowerCase())
    ? name
    : `${name}${building.counter}`

type KeepIdentityArgs = {
  projection: object
  key: string
  identity: RunIdentity
}

/** `fn()`, or `undefined` when it throws: the fault is reported where the run meets it. */
const tryOrUndefined = <Result>(fn: () => Result): Result | undefined => {
  try {
    return fn()
  } catch {
    return undefined
  }
}

/** How a user fixes two export paths that differ only in case, for the error of `fileCase: strict`. */
const FILE_CASE_STRICT_FIX =
  "Give one of the two another path, in `toExportPath` of a clone of the generator or with the generator's enrichment for a name, or set `settings.generate.fileCase` in skmtc.config.json to `merge` (the default), which puts the definitions of both into the file of the first."

/** How a generator fixes a path it gave as written, for the error with `fileCase: merge`. */
const FILE_CASE_RAW_PATH_FIX =
  '`settings.generate.fileCase: merge` joins export paths only. This path was given as written, to `registerInto`, `registerJson`, `registerMarkdown` or a `destinationPath`: give it the spelling of the other.'

/** What one of a generator's subjects is called on its log line. */
const toSubjectNoun = ({ type }: GeneratorEntry): string => {
  switch (type) {
    case 'oasOperation':
      return 'operation'
    case 'webhook':
      return 'webhook'
    case 'model':
      return 'model'
    default: {
      const _exhaustive: never = type
      throw new Error(`Invalid generator type: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

/**
 * Arguments for applying package imports to a generated file.
 *
 * Used to configure import statements and dependencies when generating
 * code files that need to reference external packages or modules.
 */
export type ApplyPackageImportsArgs = {
  /** The destination file path where imports should be applied */
  destinationPath: WorkspacePath
  /** The export path for the module being imported */
  exportPath: WorkspacePath
}

/**
 * Arguments for creating and registering a definition from a schema.
 *
 * Used to transform OpenAPI schema objects into code definitions and
 * register them in the generation context for output file creation.
 *
 * @template Schema - The schema type extending SchemaType
 */
export type CreateAndRegisterDefinition<Schema extends SchemaType> = {
  /** The OpenAPI schema to transform into a definition */
  schema: Schema
  /** The identifier for the generated definition */
  identifier: IdentifierBase
  /** The destination file path where the definition should be registered */
  destinationPath: WorkspacePath
  /** Function to transform the schema into a generated value */
  schemaToValueFn: SchemaToValueFn
  /** Whether to exclude this definition from exports */
  noExport?: boolean
}

/**
 * Arguments for retrieving operation-specific settings.
 *
 * Used to get generator-specific configuration for a particular
 * OpenAPI operation based on its path and HTTP method.
 */
export type GetOperationSettingsArgs = {
  /** The ID of the generator requesting settings */
  generatorId: string
  /** The API path for the operation */
  path: string
  /** The HTTP method for the operation */
  method: Method
}

/**
 * Arguments for adding render dependencies for an operation.
 *
 * Used to specify additional dependencies that should be included
 * when rendering code for a specific OpenAPI operation.
 */
export type AddRenderDependencyArgs = {
  /** The ID of the generator adding dependencies */
  generatorId: string
  /** The OpenAPI operation requiring dependencies */
  operation: OasOperation
  /** Array of dependency names or paths to include */
  dependencies: string[]
}

/**
 * Arguments for retrieving model-specific settings.
 *
 * Used to get generator-specific configuration for a particular
 * OpenAPI model based on its reference name.
 */
export type ToModelSettingsArgs = {
  /** The ID of the generator requesting model settings */
  generatorId: string
  /** The model's ref */
  ref: RefParts
}

/**
 * Return type for insert operations in the generation context.
 *
 * Represents the result of inserting content into the generation
 * context, providing type-safe access to the inserted content.
 *
 * @template V - The generated value type
 * @template T - The generation type
 * @template EnrichmentType - The enrichment data type
 */
export type InsertReturn<V extends GeneratedValue, EnrichmentType> = Inserted<V, EnrichmentType>

/** The subject scope of an umbrella, as `JSON.stringify` writes it. */
type WrittenSubject = { subject?: unknown }

/** What the seed of one subject asks its entry, for each variant. */
type VariantDefaultsArgs = {
  generatorId: string
  /** The entry's `toVariants` for the subject. `undefined` when the entry has none. */
  toVariants: () => string[] | undefined
  isSupported: (variant: string) => boolean
  /** The entry's `toEnrichmentDefaults` for the subject and a variant. */
  toDefaults: (variant: string) => unknown
}

/** A non-null object — the subject-scope leaf of an enrichment-defaults umbrella
 *  (`{ fields, title, … }`). Narrows `unknown` without an `as` cast. */
const isEnrichmentLeaf = (value: unknown): value is EnrichmentDefaultsLeaf =>
  typeof value === 'object' && value !== null

/**
 * The context of the generate phase, the second of the three phases.
 *
 * The engine runs each generator over the parsed document and passes this
 * context to its `transform`. A generator uses it to:
 *
 * - insert a projection: {@link insert}. It makes the
 *   definition on the first call, uses that definition again after it, and adds
 *   the import to the file that needs it
 * - register imports and definitions in a file, with the `register` function
 *   of its language package. That function makes the file when it does not
 *   exist, then calls {@link register}, which takes only the language's import
 *   objects and throws when the file does not exist
 * - look up a model's schema: {@link resolveSchemaRefOnce}
 *
 * @example Insert a projection for each model
 * ```typescript
 * transform({ context, ref, variant }) {
 *   context.insert({ projection: MyProjection, ref, variant })
 * }
 * ```
 */
export class GenerateContext implements GenerateContextType {
  #files: Map<string, FileBase>
  /** Each subject whose generation threw: its trail and the error message. */
  #failedItems: FailedItem[] = []
  /** Each file's path, by a hash of it folded (case, Unicode form): a file system that ignores case sees one file. */
  #foldedPaths = new FoldedPaths<WorkspacePath>()
  /** The name of each definition, by the scope its language gives the name: `settings.generate.deduplicate`. */
  #nameClaims = new NameClaims()
  /** The projection classes whose component models, or whose operations, have their names. */
  #namedProjections = new Set<object>()
  /** Whether the run has named the definitions of the projection classes that its entries declare. */
  #namedDeclared = false
  /** The names with a counter that the run has reported. */
  #reportedCounters = new WeakSet<RunIdentity>()
  /** Each definition whose projection is built now, the innermost last: its name and its counter. */
  #building: BuildingDefinition[] = []
  /** By a destination path as a generator gives it: the file of its inline definitions. */
  #inlinePaths = new Map<string, WorkspacePath>()
  /** The operations of a run that builds them on read. */
  #builtOnRead: BuiltOnRead | undefined
  /**
   * What the run resolved and a user can want to change: each definition in
   * use that got a counter. The run reads it also after a failure.
   */
  readonly issues: ParseIssue[] = []
  /** The paths of the files that were given to the host and let go. */
  #released = new Set<string>()
  /** The paths of the files that an Index, or another projection with params, is in. The run gives them at its end. */
  #keptToEnd = new Set<string>()
  #previews: Record<string, Preview>
  /**
   * Parsed source document, wrapped in {@link SkmtcParsedDocument}.
   * Canonical representation; model and operation dispatch read through this.
   */
  document: SkmtcParsedDocument
  /** The settings of the run: the ones the host gives, with a default for each that generation reads. */
  settings: RunSettings
  /** Logger instance for tracking generation progress */
  logger: Logger
  /** Function to capture processing results at current stack position */
  captureCurrentResult: (result: ResultType, stackTrail: StackTrail) => void
  /** Function that returns the generator configuration map */
  toGeneratorConfigMap: <EnrichmentType = undefined>() => GeneratorsMapContainer<EnrichmentType>

  /** The pending models, outermost first: the last is the model whose projection constructor is running. */
  pendingStack: PendingDefinition[] = []
  /**
   * Creates a new GenerateContext instance for the generation phase.
   *
   * @param args - Constructor arguments including document, settings, and handlers
   */
  /** Shared attribution capture channel (see {@link ConstructorArgs}). */
  #captureChannel: CaptureChannel | undefined

  /**
   * Records every enrichment lookup during the walk; finalized into
   * `enrichmentWarnings` at the end of {@link toArtifacts}.
   */
  #enrichmentAudit: EnrichmentAudit

  /** Whether the settings of the run have enrichments. They do not change in a run, so the constructor reads them once. */
  #hasEnrichments: boolean

  /** See {@link currentSubjectTrail}. */
  #currentSubjectTrail: StackTrail | undefined

  /** Whether each generator logs a line after it ran. */
  #logsGeneratorLines: boolean

  /** The counts of the generator {@link toArtifacts} is running. */
  #subjectCounts: SubjectCounts = { offered: 0, transformed: 0, failed: 0 }

  constructor({
    document,
    settings,
    logger,
    captureCurrentResult,
    toGeneratorConfigMap,
    captureChannel,
    logsGeneratorLines = false
  }: ConstructorArgs) {
    this.logger = logger
    this.#logsGeneratorLines = logsGeneratorLines
    this.#files = new Map()
    this.#previews = {}
    this.document = document
    this.settings = toRunSettings(settings)
    this.#hasEnrichments = !isEmpty(this.settings.enrichments)
    this.captureCurrentResult = captureCurrentResult
    this.toGeneratorConfigMap = toGeneratorConfigMap
    this.#captureChannel = captureChannel
    this.#enrichmentAudit = new EnrichmentAudit()
  }

  /**
   * The recording enrichment accessor — the single choke point every
   * enrichment lookup routes through (dispatch loops, the parse of a
   * subject's enrichments, the Drivers' peer-variant guards). Segments are
   * literal keys (`getPath` keeps dotted paths intact); the read is
   * recorded so the post-walk consumption audit can flag configured
   * entries no lookup ever touched.
   */
  readEnrichment(segments: readonly string[]): unknown {
    // Recording only matters when there is config to audit — on the common
    // no-enrichment run, skip the bookkeeping entirely (finalize would
    // early-return anyway, so the consumed sets would be pure waste).
    if (this.#hasEnrichments) {
      this.#enrichmentAudit.consume(segments)
    }
    return getPath(this.settings, ['enrichments', ...segments])
  }

  /**
   * Read the `{ subject, generator, stack }` enrichments of a generator and
   * parse them with `schema`. An entry's `toEnrichments` calls it: the entry
   * knows its id, its schema and where its kind of subject has its values.
   * Core does the same for each kind: it records the reads
   * ({@link readEnrichment}), reports each key the schema drops, and names
   * the place of each wrong value.
   *
   * The `stack` scope is exempt from the check for dropped keys. All
   * generators share it and each one declares only the keys it reads, so a
   * key it does not know is not a typo.
   *
   * @throws on a value of the wrong type. The check for dropped keys runs
   *   first, so a throw hides none of them.
   */
  parseEnrichments<EnrichmentType>({
    generatorId,
    subjectPath,
    schema
  }: ParseEnrichmentsArgs<EnrichmentType>): EnrichmentType {
    const raw = {
      subject: this.readEnrichment([generatorId, ...subjectPath]),
      generator: this.readEnrichment([generatorId, GENERATOR_ENRICHMENT_KEY]),
      stack: this.readEnrichment([STACK_ENRICHMENT_KEY])
    }

    const toRoutingPath = ([scope, ...leafPath]: readonly string[]): string[] => {
      switch (scope) {
        case 'subject':
          return [generatorId, ...subjectPath, ...leafPath]
        case 'generator':
          return [generatorId, GENERATOR_ENRICHMENT_KEY, ...leafPath]
        case 'stack':
          return [STACK_ENRICHMENT_KEY, ...leafPath]
        default:
          return [generatorId]
      }
    }

    const unknownKeys = findUnknownKeys(schema, { subject: raw.subject, generator: raw.generator })

    unknownKeys.forEach(({ path, suggestion }) => {
      const routingPath = toRoutingPath(path)

      this.reportEnrichmentWarning({
        level: 'warning',
        type: 'UNKNOWN_ENRICHMENT_KEY',
        path: routingPath,
        message:
          `unknown enrichment key '${routingPath[routingPath.length - 1]}' at ` +
          `'${formatEnrichmentPath(routingPath.slice(0, -1))}' — ignored` +
          (suggestion !== undefined ? ` (did you mean '${suggestion}'?)` : ''),
        ...(suggestion !== undefined ? { suggestion } : {})
      })
    })

    return parseEnrichmentValue({ schema, value: raw, generatorId, toRoutingPath })
  }

  /**
   * Each generator that an entry says it inserts is in the stack. One error
   * names every one that is not, so a user finds them all in one run.
   *
   * It reads the `projections` that each entry declares. An entry that
   * declares none is not checked here: its first insert of a generator that
   * is not in the stack fails with the same cause. A generator that
   * `settings.skip` names whole takes no subject, so its list is not read.
   * Another generator can still insert its projection, which can insert its
   * own peers: one of those that is not in the stack fails at its insert.
   */
  #assertDeclaredGeneratorsInStack(generators: GeneratorEntry[]): void {
    const stackIds = generators.map(({ id }) => id)
    const skipped = this.settings.skip

    const missing = generators
      .filter(({ id }) => !skipped.includes(id))
      .flatMap(entry =>
        (entry.projections ?? [])
          .filter(projection => !stackIds.includes(projection.id))
          .map(projection => `'${projection.id}' (inserted by '${entry.id}')`)
      )

    if (missing.length > 0) {
      throw new Error(toMissingGeneratorsMessage([...new Set(missing)]))
    }
  }

  /** Add a warning to this run's enrichment audit (deduplicated). */
  reportEnrichmentWarning(warning: EnrichmentWarning): void {
    this.#enrichmentAudit.report(warning)
  }

  /**
   * Emit the `SKIPPED_SUBJECT_ENRICHMENT` info line when a skip/include
   * filter excludes an item the consumer wrote an enrichment for. Info,
   * not warning: the entry is addressed correctly, and a temporary skip
   * must not read as dead config.
   */
  #reportSkippedEnrichment(block: unknown, variant: string, path: readonly string[]): void {
    if (!hasVariantEnrichment(block, variant)) return

    this.#enrichmentAudit.report({
      level: 'info',
      type: 'SKIPPED_SUBJECT_ENRICHMENT',
      path,
      message:
        `enrichment at '${formatEnrichmentPath(path)}' targets a skipped item — ` +
        `it was not applied in this run`
    })
  }

  /**
   * The active attribution capture sink, or `undefined` outside the
   * capture interval. Every `SnippetBase` instance's `toString` wrapper
   * reads this; `RenderContext` opens/closes the interval by flipping the
   * shared channel's `sink`.
   */
  get captureSink(): CaptureSink | undefined {
    return this.#captureChannel?.sink
  }

  /**
   * Whether this run has a capturing render: it was given a capture
   * channel. A `SnippetBase` instance installs its `toString` wrapper only
   * then.
   */
  get capturesRender(): boolean {
    return this.#captureChannel !== undefined
  }

  /** Logs a caught error with its message, keeping the error for the line's `error` field. */
  #logError(error: unknown): void {
    this.logger.error(toSerializedError(error).message, error)
  }

  /**
   * One subject's generation threw: log it and record `error` on the
   * subject, so the run reports every subject that failed, and remember it.
   * `toArtifacts` fails the run once every generator has run.
   */
  #failItem(error: unknown, stackTrail: StackTrail): void {
    this.#logError(error)
    this.#captureSubjectResult('error', stackTrail)
    this.#failedItems.push({ trail: `${stackTrail}`, message: toSerializedError(error).message })
  }

  /**
   * Captures the one result of a subject variant, and counts it for the
   * generator's line.
   */
  #captureSubjectResult(result: ResultType, stackTrail: StackTrail): void {
    this.captureCurrentResult(result, stackTrail)

    this.#subjectCounts.offered += 1

    if (result === 'success' || result === 'error') {
      this.#subjectCounts.transformed += 1
    }

    if (result === 'error') {
      this.#subjectCounts.failed += 1
    }
  }

  /**
   * The trail of the subject whose variant is being generated, or
   * `undefined` outside one. Log lines and the results the logger
   * records are addressed by it.
   */
  get currentSubjectTrail(): StackTrail | undefined {
    return this.#currentSubjectTrail
  }

  /**
   * Runs `fn` with {@link currentSubjectTrail} set to `stackTrail`, and
   * restores the previous value afterwards.
   */
  withSubjectTrail<T>(stackTrail: StackTrail, fn: () => T): T {
    const previous = this.#currentSubjectTrail
    this.#currentSubjectTrail = stackTrail
    try {
      return fn()
    } finally {
      this.#currentSubjectTrail = previous
    }
  }

  /**
   * The generate phase in one step. It gives no file before the end.
   *
   * @internal
   */
  toArtifacts(stackTrail: StackTrail): GenerateResult {
    return runToEnd(this.toArtifactsSteps(stackTrail))
  }

  /**
   * The generate phase. With `release`, it yields each file when the file is
   * complete. Without it, it yields nothing.
   *
   * @internal
   */
  *toArtifactsSteps(
    stackTrail: StackTrail,
    release?: FileRelease
  ): Generator<ArtifactStep, GenerateResult, void> {
    const generators: GeneratorEntry[] = Object.values(this.toGeneratorConfigMap())

    this.#assertDeclaredGeneratorsInStack(generators)

    // A run that gives each file when it is complete goes subject by
    // subject. Any other run goes generator by generator, by kind: the
    // models, the operations, the webhooks. Both write the same files,
    // whatever the order of the kinds in the config; a file that more than
    // one generator inserts into can have its definitions in another order.
    // A naming static that a generator calls in the run answers with the
    // name the run gave the model. The run subject by subject sets that for
    // each step: another run can run while it is paused.
    if (release !== undefined) {
      yield* this.#runBySubject(this.document.value, generators, stackTrail, release)
    } else {
      whileGenerating(this, () => this.#runByGenerator(generators, stackTrail))
    }

    // Post-walk consumption audit: every enrichment lookup above was
    // recorded; configured paths no lookup touched are dead config —
    // typo'd ids / paths / methods / model names, or entries orphaned by
    // spec evolution. Warn-level, fail-open.
    const enrichmentWarnings = this.#enrichmentAudit.finalize({
      enrichments: this.settings.enrichments,
      generators: generators.map(({ id, type }) => ({ id, type })),
      skippedGeneratorIds: this.settings.skip.filter(
        (entry): entry is string => typeof entry === 'string'
      )
    })

    // Generation runs our code over a document parsing has already made
    // safe, so an error here is a bug to fix, not data to tolerate: the run
    // fails, and writes nothing. Every subject that failed is in the log
    // and in the results.
    if (this.#failedItems.length > 0) {
      throw new GenerationFailure(this.#failedItems, enrichmentWarnings)
    }

    return {
      files: this.#files,
      previews: this.#previews,
      enrichmentWarnings
    }
  }

  /**
   * @internal
   * The file plan of a run of this context: which of `subjects` hold each
   * file, from the projection classes that the entries of the run declared.
   * An entry that declared none adds no file to the plan, and a generator
   * that `settings.skip` names whole adds none either. Building the plan
   * leaves the run as it is: its reads of enrichments are not recorded.
   */
  toFilePlan({ subjects, reach }: ToFilePlanArgs): FilePlan {
    const skipped = this.settings.skip
    const generators: GeneratorEntry[] = Object.values(this.toGeneratorConfigMap())

    const projections = generators
      .filter(({ id }) => !skipped.includes(id))
      .flatMap(generator => generator.projections ?? [])

    // The plan keeps both functions, so they are made where they close over no subject.
    const toFilePath = this.#toFilePlanPath()
    const toWorkspacePath = this.#toWorkspacePathOfGenerator()
    const findEntry = this.#toFindEntry()

    return this.#enrichmentAudit.withoutRecording(
      () =>
        new FilePlan({
          context: this,
          subjects,
          projections: [...new Set(projections)],
          reach,
          toFilePath,
          toWorkspacePath,
          findEntry
        })
    )
  }

  /** How the file plan finds the entry of a projection's generator. */
  #toFindEntry(): (generatorId: string) => GeneratorEntry<unknown> {
    return generatorId => this.#findEntry<unknown>(generatorId)
  }

  /** How the file plan finds the path of a definition's file. */
  #toFilePlanPath(): (exportPath: WorkspacePath) => WorkspacePath {
    // The plan joins the paths that differ only in case by itself. The run
    // keeps the spelling that a definition asks for first, so a run with a
    // plan and a run with none give a file the same path.
    const planned = new FoldedPaths<WorkspacePath>()

    return exportPath => (this.#mergesFileCase ? (planned.add(exportPath) ?? exportPath) : exportPath)
  }

  /**
   * The run generator by generator: one generator runs all its subjects, then
   * the next one. The model generators run first, then the operation
   * generators, then the webhook generators; generators of one kind keep the
   * order of the config. A model's file thus starts from the model, as in
   * {@link #runBySubject}, and not from the first operation that gets to it.
   */
  #runByGenerator(listed: GeneratorEntry[], stackTrail: StackTrail): void {
    const generators = listed.toSorted((first, second) => toKindRank(first) - toKindRank(second))

    generators.forEach(entry => {
      stackTrail.trace(entry.id, st => {
        // Whole-generator skip (string entry in `skip`). No per-operation
        // `skipped` results emitted.
        if (this.settings.skip.includes(entry.id)) {
          this.#logGeneratorLine(st, `${entry.id}: skipped by settings.skip`)
          return
        }

        const startedAt = performance.now()
        const fileCountBefore = this.#files.size
        this.#subjectCounts = { offered: 0, transformed: 0, failed: 0 }

        this.#runGenerator(entry, st)

        const { offered, transformed, failed } = this.#subjectCounts
        const fileCount = this.#files.size - fileCountBefore
        const milliseconds = Math.round(performance.now() - startedAt)

        this.#logGeneratorLine(
          st,
          `${entry.id}: ${transformed} of ${toCountPhrase(offered, toSubjectNoun(entry))}, ` +
            `${failed} failed, ${toCountPhrase(fileCount, 'file')}, ${milliseconds} ms`
        )
      })
    })
  }

  /**
   * The run subject by subject: for one subject, every generator of its
   * kind, in the order of the run. When a subject has run, the files that
   * the plan says no later subject holds are given to `release.onFile` and
   * let go.
   *
   * The models run in document order, and so do the operations, and then
   * the webhooks. An operation runs when each model up to the last one it
   * can get to has run. A file that only one generator inserts into keeps
   * its bytes as {@link #runByGenerator} writes them. A file that more than
   * one generator inserts into has its definitions in the order of the
   * subjects. {@link #runByGenerator} takes the kinds in the same order, so
   * the order of the config does not add to that difference.
   *
   * The run is paused only in `onFile`, and it is not the active run then.
   */
  *#runBySubject(
    oasDocument: OasDocument,
    generators: GeneratorEntry[],
    stackTrail: StackTrail,
    { reach, onFile }: FileRelease
  ): Generator<ArtifactStep, void, void> {
    const { runs, ...planned } = whileGenerating(this, () =>
      this.#toPlannedSteps(oasDocument, generators, stackTrail, reach)
    )

    while (planned.pending.length > 0) {
      for (const path of whileGenerating(this, () => this.#runNextStep(planned))) {
        yield* this.#release(path, onFile)
      }
    }

    ;[...runs.models, ...runs.operations, ...runs.webhooks].forEach(run => {
      this.#logGeneratorLine(
        run.trail,
        `${run.entry.id}: ${run.counts.transformed} of ${toCountPhrase(run.counts.offered, toSubjectNoun(run.entry))}, ` +
          `${run.counts.failed} failed, ${toCountPhrase(run.files, 'file')}, ${Math.round(run.milliseconds)} ms`
      )
    })
  }

  /**
   * Runs the next step of {@link #runBySubject}, and returns the paths of the
   * files that are complete after it. The step leaves `pending` before it
   * runs, and only this call holds it, so the step and its subject go once it
   * has finished, also while the run is paused.
   */
  #runNextStep({ pending, builtOnRead, plan }: PlannedSteps): readonly WorkspacePath[] {
    const step = pending.pop()

    if (step === undefined) {
      return []
    }

    builtOnRead?.start(step.subject)
    step.run()

    const complete = plan.finish(step.subject)

    builtOnRead?.finish(step.subject)

    // A run that has failed gives no more files: it will write nothing.
    return this.#failedItems.length === 0 ? complete : []
  }

  /**
   * The generator runs and the steps of {@link #runBySubject}, last step
   * first, with the file plan and the schemas built on read. Nothing else
   * holds the steps or their subjects: the lists they are ordered and
   * planned with end here.
   */
  #toPlannedSteps(oasDocument: OasDocument, generators: GeneratorEntry[], stackTrail: StackTrail, reach: Reach) {
    const runs = this.#toGeneratorRuns(generators, stackTrail)
    const models = this.#schemaRefNames().map(refName => new ModelSubject(this.#toSubjectRef(refName)))
    const modelSteps = this.#toSteps(models, runs.models)

    const laterSteps = [
      ...this.#toSteps(oasDocument.operations.map(operation => new OasOperationSubject(operation)), runs.operations),
      ...this.#toSteps(oasDocument.webhooks.map(webhook => new WebhookSubject(webhook)), runs.webhooks)
    ]

    const position = new Map(models.map((subject, index) => [toModelKey(subject.ref), index]))

    // How many models a step waits for: each model up to the last one it can get to.
    const toModelCount = ({ subject }: Step): number =>
      subject
        .toNamedModels(reach)
        .flatMap(key => reach.ofModel(fromModelKey(key)))
        .reduce((count, key) => Math.max(count, (position.get(key) ?? -1) + 1), 0)

    // The operations stay in document order too, so a step waits for no fewer
    // models than the step before it. A file that every operation adds to
    // then has its entries in the order of the document.
    const waitsFor: number[] = []

    laterSteps.forEach(step => {
      waitsFor.push(Math.max(waitsFor.at(-1) ?? 0, toModelCount(step)))
    })

    const readyAfter = Map.groupBy(laterSteps, (_step, index) => waitsFor[index])

    const steps = [
      ...(readyAfter.get(0) ?? []),
      ...modelSteps.flatMap((step, index) => [step, ...(readyAfter.get(index + 1) ?? [])])
    ]

    const subjects = steps.map(({ subject }) => subject)
    // Each operation and schema is built when it is read, by the plan too:
    // pass 1 kept no operation's body, and a mark in place of each schema.
    const builtOnRead = BuiltOnRead.start({ document: oasDocument, subjects, reach })

    // The plan asks for export paths, and a path can need the name of each operation.
    this.#builtOnRead = builtOnRead
    const plan = this.toFilePlan({ subjects, reach })

    // From here each step builds its operation again.
    builtOnRead?.planBuilt()
    // The plan and the schemas built on read have read the reach of each model the run reads.
    reach.releasePlaces()

    return { runs, pending: steps.reverse(), builtOnRead, plan }
  }

  /**
   * Each generator of the run that takes a subject of an OpenAPI document,
   * by the kind it takes, with its trail and its filters. A generator that
   * `settings.skip` names whole is left out, and logs that, as in
   * {@link #runByGenerator}.
   */
  #toGeneratorRuns(generators: GeneratorEntry[], stackTrail: StackTrail) {
    const toRun = <EntryType extends GeneratorEntry, Filter>(
      entry: EntryType,
      filters: SubjectFilters<Filter>
    ): GeneratorRun<EntryType, Filter> => ({
      entry,
      trail: stackTrail.clone().append(entry.id),
      filters,
      counts: { offered: 0, transformed: 0, failed: 0 },
      milliseconds: 0,
      files: 0
    })

    const toFilter = (kind: 'skip' | 'include', id: string) => toGeneratorFilter(this.settings[kind], id)

    const toPathFilters = (id: string) => ({
      include: toIncludePaths(toFilter('include', id), id),
      skip: toSkipPaths(toFilter('skip', id), id)
    })

    const active = generators.filter(({ id }) => {
      const isSkipped = this.settings.skip.includes(id)

      if (isSkipped) {
        this.#logGeneratorLine(stackTrail.clone().append(id), `${id}: skipped by settings.skip`)
      }

      return !isSkipped
    })

    return {
      models: active.flatMap(entry =>
        entry.type === 'model'
          ? [
              toRun(entry, {
                include: toIncludeModels(toFilter('include', entry.id), entry.id),
                skip: toSkipModels(toFilter('skip', entry.id), entry.id)
              })
            ]
          : []
      ),
      operations: active.flatMap(entry =>
        entry.type === 'oasOperation' ? [toRun(entry, toPathFilters(entry.id))] : []
      ),
      webhooks: active.flatMap(entry => (entry.type === 'webhook' ? [toRun(entry, toPathFilters(entry.id))] : []))
    }
  }

  /** One step for each subject: every generator of its kind runs it, with its own counts and time. */
  #toSteps<EntryType extends GeneratorEntry, Filter>(
    subjects: Subject<EntryType, Filter>[],
    runs: GeneratorRun<EntryType, Filter>[]
  ): Step[] {
    return subjects.map(subject => ({
      subject,
      run: () => {
        runs.forEach(run => {
          const startedAt = performance.now()
          const fileCountBefore = this.#files.size

          this.#subjectCounts = run.counts
          this.#runSubjects(run.entry, [subject], run.filters, run.trail)

          run.milliseconds += performance.now() - startedAt
          run.files += this.#files.size - fileCountBefore
        })
      }
    }))
  }

  /**
   * Gives a complete file to the host and lets it go. A file that no
   * generator wrote has nothing to give. A file in `#keptToEnd` stays: it
   * goes to the host with the files that are left at the end of the run.
   */
  *#release(
    plannedPath: WorkspacePath,
    onFile: FileRelease['onFile']
  ): Generator<ArtifactStep, void, void> {
    // The plan has its own spelling of a path that differs from another only in case.
    const path = this.#toKeptPath(plannedPath)
    const file = this.#files.get(path)

    if (file === undefined || this.#keptToEnd.has(path)) {
      return
    }

    yield* onFile(path, file)
    this.#files.delete(path)
    this.#released.add(path)
    // Where a name is one definition in a file, the names of the file go
    // with it: the plan gives a file when nothing more is written to it.
    this.#nameClaims.release(path)
  }

  /**
   * A read or a write of a file that was given to the host is a fault: the
   * file is gone. It means a generator got to a file that the plan does not
   * give its subject: by a projection that its entry does not list, by a
   * model that the subject does not reach through `$ref`s, or by a listed
   * projection that answers through `this` and so unlike the one the plan
   * asked for it (see `DeclaredProjection`).
   */
  #affirmNotReleased(path: string): void {
    if (this.#released.has(path)) {
      throw new Error(
        `File '${path}' was complete and given to the host before this subject used it. ` +
          `A generator inserts a projection that its entry does not list in 'projections', ` +
          `or inserts a model that this subject does not reach through '$ref's, ` +
          `or a static of a listed projection answers differently through 'this' from one that shares it.`
      )
    }
  }

  /**
   * Keeps the file of a projection with params, such as an Index, to the end
   * of the run. No entry lists such a projection, so the file plan does not
   * know its file, and any later subject can insert into it again. Only a
   * file that was given before the first insert is too late to keep.
   */
  #keepToEnd({ name, exportPath }: RunIdentity, generatorId: string): void {
    if (this.#released.has(exportPath)) {
      throw new Error(
        `File '${exportPath}' was complete and given to the host before the first insert of '${name}'. ` +
          `'${name}' of '${generatorId}' is an Index or another projection with params. No entry lists it in ` +
          `'projections', so the run learns its file only from that insert. In its 'toExportPath', give ` +
          `'${name}' a file that no projection in a 'projections' list writes to.`
      )
    }

    this.#keptToEnd.add(exportPath)
  }

  /**
   * Logs `message` at INFO with the generator's trail, when
   * {@link #logsGeneratorLines}. The count of files is of the files the
   * generator added: a file another generator added first is counted on
   * that generator's line.
   */
  #logGeneratorLine(generatorTrail: StackTrail, message: string): void {
    if (!this.#logsGeneratorLines) {
      return
    }

    this.withSubjectTrail(generatorTrail, () => this.logger.info(message))
  }

  /** Runs one generator over its subjects, which `settings.include` and `settings.skip` filter. */
  #runGenerator(entry: GeneratorEntry, st: StackTrail): void {
    // `include` is per-generator, not document-global. A generator
    // with a per-operation include slice runs in allow-list mode
    // (only the listed operations); a generator absent from
    // `include` is unaffected and runs default-on. There is
    // therefore no whole-generator include gate here — the slice
    // extracted below is applied per subject and variant in `#runSubjects`.
    // (Whole-generator opt-out is `skip`. A bare-string `include`
    // entry carries no per-operation filter and is a no-op.)

    // skmtc#330: every object entry for this generator, merged, not only the first one.
    const skip = toGeneratorFilter(this.settings.skip, entry.id)

    // Extract the per-generator include slice (if any). Same
    // dispatch shape as skip: object entries get matched by key,
    // string entries don't produce a per-op filter (they mean
    // "everything from this generator is included", which is
    // semantically equivalent to "no per-op filter" once the
    // whole-generator gate above has admitted us).
    const include = toGeneratorFilter(this.settings.include, entry.id)

    switch (entry.type) {
      case 'oasOperation':
        this.#runSubjects(
          entry,
          this.document.value.operations.map(operation => new OasOperationSubject(operation)),
          {
            include: toIncludePaths(include, entry.id),
            skip: toSkipPaths(skip, entry.id)
          },
          st
        )
        break
      case 'webhook':
        this.#runSubjects(
          entry,
          this.document.value.webhooks.map(webhook => new WebhookSubject(webhook)),
          {
            include: toIncludePaths(include, entry.id),
            skip: toSkipPaths(skip, entry.id)
          },
          st
        )
        break
      case 'model':
        this.#runSubjects(
          entry,
          this.#schemaRefNames().map(refName => new ModelSubject(this.#toSubjectRef(refName))),
          {
            include: toIncludeModels(include, entry.id),
            skip: toSkipModels(skip, entry.id)
          },
          st
        )
        break
      default: {
        const _exhaustive: never = entry
        throw new Error(`Invalid generator type: ${JSON.stringify(_exhaustive)}`)
      }
    }
  }

  /**
   * Evaluate each generator's `isSupported` over the parsed document's subjects
   * and report the subjects each generator supports — capability only, no
   * transform and no render. Operation generators report the operations their
   * `isSupported` accepts; model generators report the models theirs accepts
   * (a generator that declares no `isSupported` defaults to every subject).
   */
  toSupportedSubjects(): SupportedSubjects {
    const generators: GeneratorEntry[] = Object.values(this.toGeneratorConfigMap())
    const out: SupportedSubjects = {}

    generators.forEach(entry => {
      switch (entry.type) {
        case 'oasOperation': {
          const operations = this.document.value.operations
            .filter(operation =>
              entry.isSupported({
                context: this,
                operation,
                variant: DEFAULT_VARIANT
              })
            )
            .map(operation => ({ path: operation.path, method: operation.method }))
          setOwn(out, entry.id, { type: 'oasOperation', operations })
          break
        }
        case 'webhook': {
          const webhooks = this.document.value.webhooks
            .filter(webhook =>
              entry.isSupported({
                context: this,
                webhook,
                variant: DEFAULT_VARIANT
              })
            )
            .map(webhook => ({ name: webhook.name, method: webhook.method }))
          setOwn(out, entry.id, { type: 'webhook', webhooks })
          break
        }
        case 'model': {
          const models = this.#schemaRefNames().filter(refName =>
            entry.isSupported({
              context: this,
              ref: this.#toSubjectRef(refName),
              variant: DEFAULT_VARIANT
            })
          )
          setOwn(out, entry.id, { type: 'model', models })
          break
        }
        default: {
          const _exhaustive: never = entry
          throw new Error(`Invalid generator type: ${JSON.stringify(_exhaustive)}`)
        }
      }
    })

    return out
  }

  /** Every component schema refName in the document, as a flat array. */
  #schemaRefNames(): RefName[] {
    return [...this.document.value.components.toSchemasRefNames()]
  }

  /**
   * The seed enrichment values each configured generator derives from the
   * document — the *values* counterpart of {@link toSupportedSubjects}. For
   * every generator that advertises `toEnrichmentDefaults`, calls it over the
   * subjects the generator supports and keeps the non-`undefined` subject-scope
   * leaves, keyed by the `skmtc.config.json#settings.enrichments` routing:
   * `[id][path][method]['main']` for operations, `[id][refName]['main']` for
   * models. Seeding targets the `'main'` variant; a generator that advertises
   * no defaults (or whose every subject returns `undefined`) is omitted.
   *
   * Like {@link toSupportedSubjects} it neither transforms nor renders, and is
   * defensive: a hook that throws contributes nothing rather than failing the
   * whole pass, and {@link issues} names its generator.
   */
  toEnrichmentDefaults(): EnrichmentDefaults {
    const generators: GeneratorEntry[] = Object.values(this.toGeneratorConfigMap())
    const out: EnrichmentDefaults = {}

    generators.forEach(entry => {
      switch (entry.type) {
        case 'oasOperation': {
          const toDefaults = entry.toEnrichmentDefaults
          if (!toDefaults) break

          const operations: OperationEnrichmentDefaults = {}
          this.document.value.operations.forEach(operation => {
            const leaves = this.#variantDefaults({
              generatorId: entry.id,
              toVariants: () => entry.toVariants?.({ operation, context: this }),
              isSupported: variant => entry.isSupported({ context: this, operation, variant }),
              toDefaults: variant => toDefaults({ operation, context: this, variant })
            })
            if (leaves === undefined) return

            setOwn(toOwnChild(operations, operation.path), operation.method, leaves)
          })

          if (Object.keys(operations).length > 0) {
            setOwn(out, entry.id, operations)
          }
          break
        }
        case 'webhook': {
          const toDefaults = entry.toEnrichmentDefaults
          if (!toDefaults) break

          const webhooks: WebhookEnrichmentDefaults = {}
          this.document.value.webhooks.forEach(webhook => {
            const leaves = this.#variantDefaults({
              generatorId: entry.id,
              toVariants: () => entry.toVariants?.({ webhook, context: this }),
              isSupported: variant => entry.isSupported({ context: this, webhook, variant }),
              toDefaults: variant => toDefaults({ webhook, context: this, variant })
            })
            if (leaves === undefined) return

            setOwn(toOwnChild(webhooks, webhook.name), webhook.method, leaves)
          })

          if (Object.keys(webhooks).length > 0) {
            setOwn(out, entry.id, webhooks)
          }
          break
        }
        case 'model': {
          const toDefaults = entry.toEnrichmentDefaults
          if (!toDefaults) break

          // Seed only the models the generator supports — mirrors the
          // operation arm. A generator that declares no `isSupported`
          // defaults to every model; the hook itself still returns
          // `undefined` for schemas it doesn't seed.
          const models: ModelEnrichmentDefaults = {}
          for (const refName of this.#schemaRefNames()) {
            const ref = this.#toSubjectRef(refName)
            const leaves = this.#variantDefaults({
              generatorId: entry.id,
              toVariants: () => entry.toVariants?.({ ref, context: this }),
              isSupported: variant => entry.isSupported({ context: this, ref, variant }),
              toDefaults: variant => toDefaults({ ref, context: this, variant })
            })
            if (leaves === undefined) continue

            setOwn(models, refName, leaves)
          }

          if (Object.keys(models).length > 0) {
            setOwn(out, entry.id, models)
          }
          break
        }
        default: {
          const _exhaustive: never = entry
          throw new Error(`Invalid generator type: ${JSON.stringify(_exhaustive)}`)
        }
      }
    })

    return out
  }

  /**
   * Run a generator's `toEnrichmentDefaults` defensively and extract its
   * subject-scope leaf. A throwing hook contributes nothing, and the first throw
   * of a generator is an issue; an umbrella with no
   * `subject` (or a non-object `subject`) is treated as "no default for this
   * subject". The run-constant `generator` / `stack` scopes are intentionally
   * ignored — seeding is subject-scope only. The leaf is what the settings file
   * would hold, so a `Maybe` in it (see `setting`) is its value, or no key.
   */
  /**
   * The seed of one subject: the leaf of `main`, and the leaf of each other
   * variant that the entry names for it (`toVariants`).
   *
   * `main` decides whether the subject is in the seed, as it decides whether
   * the subject is a supported one ({@link toSupportedSubjects}). So a
   * subject that the entry does not support as `main`, or has no leaf for
   * as `main`, has no seed, and the entry is not asked for its variants. A
   * config needs `main` beside any other variant, and each seeded subject
   * has it.
   *
   * Another variant that the entry does not support, or has no leaf for, is
   * left out.
   */
  #variantDefaults({
    generatorId,
    toVariants,
    isSupported,
    toDefaults
  }: VariantDefaultsArgs): Record<string, EnrichmentDefaultsLeaf> | undefined {
    const toLeaf = (variant: string) =>
      this.#subjectDefaults(generatorId, () => (isSupported(variant) ? toDefaults(variant) : undefined))

    const main = toLeaf(DEFAULT_VARIANT)

    if (main === undefined) {
      return undefined
    }

    const leaves: Record<string, EnrichmentDefaultsLeaf> = { [DEFAULT_VARIANT]: main }

    this.#seedVariants(generatorId, toVariants).forEach(variant => {
      const leaf = variant === DEFAULT_VARIANT ? undefined : toLeaf(variant)

      if (leaf !== undefined) {
        setOwn(leaves, variant, leaf)
      }
    })

    return leaves
  }

  /**
   * The variants that an entry names for the seed of a subject. None when it
   * has no `toVariants`, its hook throws, or a name is not a variant name.
   */
  #seedVariants(generatorId: string, toVariants: () => string[] | undefined): string[] {
    try {
      const variants = toVariants() ?? []
      const wrong = toWrongVariantNames(variants)

      if (wrong.length > 0) {
        throw new Error(
          `[${generatorId}] toVariants gave a variant name that is not valid: ${wrong.join(', ')}. ${variantNameRule}`
        )
      }

      return variants
    } catch (error) {
      this.#logError(error)
      this.#reportFailedDefaults(generatorId, error)
      return []
    }
  }

  #subjectDefaults(generatorId: string, produce: () => unknown): EnrichmentDefaultsLeaf | undefined {
    try {
      const umbrella = produce()
      if (typeof umbrella !== 'object' || umbrella === null || !('subject' in umbrella)) {
        return undefined
      }
      const { subject }: WrittenSubject = JSON.parse(JSON.stringify({ subject: umbrella.subject }))
      return isEnrichmentLeaf(subject) ? subject : undefined
    } catch (error) {
      this.#logError(error)
      this.#reportFailedDefaults(generatorId, error)
      return undefined
    }
  }

  /**
   * Runs one generator over subjects of its kind. A subject has one result
   * for each of its variants: `notSupported`, `skipped`, `success` or
   * `error`. The three kinds differ only in what a {@link Subject} answers.
   */
  #runSubjects<EntryType extends GeneratorEntry, Filter>(
    entry: EntryType,
    subjects: Subject<EntryType, Filter>[],
    filters: SubjectFilters<Filter>,
    stackTrail: StackTrail
  ) {
    subjects.forEach(subject => {
      stackTrail.trace(subject.trail, subjectTrail => {
        // The enrichments of a subject are a record of variant names, at
        // `[generatorId][...subject.enrichmentPath]`. `toVariantList` gives
        // `['main']` for a block that is absent or no record, and throws
        // for a record that lacks `main`: no output with no error is worse.
        const enrichmentPath = [entry.id, ...subject.enrichmentPath]
        const enrichments: unknown = this.readEnrichment(enrichmentPath)

        const variants = toVariantList({
          opEnrichments: enrichments,
          generatorId: entry.id,
          operationLabel: subject.label
        })

        variants.forEach(variant => {
          subjectTrail.trace(['variant', variant], st =>
            this.withSubjectTrail(st, () => {
              try {
                if (!subject.isSupported({ entry, context: this, variant })) {
                  this.#captureSubjectResult('notSupported', st)
                  return
                }

                // Order: isSupported (capability), then include (allow), then
                // skip (deny). A filter names a subject with an empty list of
                // variants, which is every variant, or with a list that has
                // this one.
                const isLeftOut =
                  (filters.include !== undefined && !subject.matches(filters.include, variant)) ||
                  subject.matches(filters.skip, variant)

                if (isLeftOut) {
                  this.#reportSkippedEnrichment(enrichments, variant, [...enrichmentPath, variant])
                  this.#captureSubjectResult('skipped', st)
                  return
                }

                subject.transform({ entry, context: this, variant })

                this.#addPreview(
                  subject.toSource({ generatorId: entry.id, variant }),
                  subject.toPreviewModule({ entry, context: this, variant })
                )

                this.#captureSubjectResult('success', st)
              } catch (error) {
                this.#failItem(error, st)
              }
            })
          )
        })
      })
    })
  }

  #addPreview(
    source: OasOperationSource | WebhookSource | ModelSource,
    module: PreviewModule | undefined
  ) {
    if (!module) {
      return
    }

    if (this.#previews[module.name]) {
      throw new Error(`Cannot override preview module "${module.name}"`)
    }

    this.#previews[module.name] = {
      module: { ...module, exportPath: this.#toPreviewPath(module.exportPath) },
      source
    }
  }

  /**
   * The path of the file that a preview names. The export path of a
   * definition of the run is finished: the file of one with a fixed name
   * (`toWorkspacePath(path, { suffix: false })`) has no generated suffix. A
   * path that `toPreviewModule` writes by hand names no file of the run yet,
   * and gets the suffix.
   */
  #toPreviewPath(exportPath: string): WorkspacePath {
    const written = this.#toKeptPath(normalizeWorkspacePath(exportPath))

    return this.#files.has(written) || this.#released.has(written)
      ? written
      : this.#toMergedPath(this.#toExportFilePath(exportPath))
  }

  /**
   * The single point where a projection-declared export path becomes
   * an engine path — the value stored into `ContentSettings.exportPath`.
   * It injects the project's generated-file suffix
   * (`skmtc.config.json#settings.generatedSuffix`, default `'.generated'`)
   * before the extension. Idempotent, so generators that still
   * hardcode the suffix are unaffected.
   *
   * Explicit `destinationPath` arguments elsewhere are deliberately
   * NOT run through this — `register`/`registerInto`/`registerJson`
   * name real files verbatim (a JSON config or a hand-named barrel
   * must not be renamed).
   */
  #toContentSettingsExportPath(exportPath: WorkspacePath): WorkspacePath {
    return this.#toMergedPath(exportPath)
  }

  /**
   * What the `toExportPath` of a projection of the generator `generatorId`
   * gets to make its path. Only `toExportPath` gets it: it is the one way
   * to make the path of a file of the run.
   */
  #toWorkspacePath(generatorId: string): ToWorkspacePath {
    return (path, options) =>
      this.#toKeptPath(
        options?.suffix === false
          ? normalizeWorkspacePath(path, { generatorId })
          : this.#toExportFilePath(path, generatorId)
      )
  }

  /**
   * {@link GenerateContext.#toWorkspacePath} for the file plan, which keeps
   * it. Made here and not in `toFilePlan`: a function made there keeps the
   * subjects of the run, which that method has in scope.
   */
  #toWorkspacePathOfGenerator(): (generatorId: string) => ToWorkspacePath {
    return generatorId => this.#toWorkspacePath(generatorId)
  }

  /** The path of the file an export path names, before paths that differ only in case are joined. */
  #toExportFilePath(exportPath: string, generatorId?: string): WorkspacePath {
    return applyGeneratedSuffixToWorkspacePath(
      normalizeWorkspacePath(exportPath, { generatorId }),
      this.settings.generatedSuffix,
      { generatorId }
    )
  }

  /** Whether a path that differs from another only in case is that path: `settings.generate.fileCase`. */
  get #mergesFileCase(): boolean {
    return this.settings.generate.fileCase !== 'strict'
  }

  /**
   * The path of the file that an export path names. With `fileCase: merge`
   * it is the first path seen that differs from `path` at most in case, so
   * two such paths are one file in one spelling, also on a file system that
   * does not ignore case.
   */
  #toMergedPath(path: WorkspacePath): WorkspacePath {
    return this.#mergesFileCase ? (this.#foldedPaths.add(path) ?? path) : path
  }

  /** With `fileCase: merge`: the spelling the run keeps for `path`, when it keeps one. */
  #toKeptPath(path: WorkspacePath): WorkspacePath {
    return this.#mergesFileCase ? (this.#foldedPaths.find(path) ?? path) : path
  }

  /** By a projection class: the name and the export path of each subject and variant it was asked for. */
  #identities = new Map<object, Map<string, RunIdentity>>()
  /** The identity of each Index of the run, by its generator key. */
  #indexIdentities = new Map<string, RunIdentity>()

  /**
   * Look up an already-registered file by path, or `undefined` if none
   * exists. In a run with `onArtifact`, a lookup of a file that was given
   * to the host throws. Neutral primitive: returns the abstract `FileBase` and never
   * constructs anything, so a (future) language-owned `register` can ask
   * "does this file exist yet?" without the engine knowing the language.
   * To create on a miss, add a file your language constructs with
   * {@link addFile} (`getFile(path) ?? addFile(lang.createFile(…))`).
   *
   * `filePath` may be in any spelling. It is normalized only when it is no
   * key: a key is a normalized path. The file's own `path` is the key.
   */
  getFile(filePath: WorkspacePath): FileBase | undefined {
    return this.getFileByWorkspacePath(filePath)
  }

  /**
   * The file whose normalized path is `path`, or `undefined`. A normalized
   * path is a key as it is, so a miss is not normalized again, as it is in
   * {@link getFile}: there is no file there in any spelling.
   */
  getFileByWorkspacePath(path: WorkspacePath): FileBase | undefined {
    const file = this.#files.get(path)

    if (file === undefined && this.#released.size > 0) {
      this.#affirmNotReleased(path)
    }

    return file
  }

  /**
   * Read-only view of every file generated so far, keyed by (normalized)
   * export path. In a run with `onArtifact` it does not have the files that
   * were given to the host. An **inspection / tooling** seam — NOT a coordination
   * surface: generators must still register via `register` / `insert*`, and
   * the storage stays `#`-private so nothing outside can mutate or re-bind it.
   *
   * Unlike {@link getFile} (which needs a path) this lets tooling *enumerate*
   * the files map — e.g. a debugger visualiser snapshotting the in-progress
   * state at a breakpoint. The `ReadonlyMap` type signals look-don't-touch.
   */
  get inspectedFiles(): ReadonlyMap<string, FileBase> {
    return this.#files
  }

  /**
   * Store a language-constructed file. The engine never constructs a
   * concrete (language) `File`; the language's `register` builds its own
   * `FileBase` subclass and hands it in here. Throws if a file already
   * exists at the (normalized) path. Sets `file.path` to that normalized
   * path, the file's key. Returns the stored file, so
   * get-or-create is a single expression at the call site
   * (`context.getFile(path) ?? context.addFile(new KtFile({ … }))`).
   */
  addFile<File extends FileBase>(file: File): File {
    const normalizedPath = file.path

    if (this.#files.has(normalizedPath)) {
      throw new Error(`File already exists: ${normalizedPath}`)
    }

    // A file that was given to the host can have another spelling of this path.
    this.#affirmNotReleased(this.#toKeptPath(normalizedPath))

    // Two paths that differ only in case are one file on a file system that
    // ignores case, as macOS's and Windows' do by default: writing the
    // second would replace the first without a word.
    const existingPath = this.#foldedPaths.add(normalizedPath)

    // The path of a definition is kept when it is asked for, so the file of
    // that path finds its own path here. With `merge`, an export path has
    // the kept spelling already: only a path given as written gets here.
    if (existingPath !== undefined && existingPath !== normalizedPath) {
      throw new Error(
        `File '${normalizedPath}' differs from '${existingPath}' only in case. On a file system that ignores case, as macOS's and Windows' do by default, they are one file. ${this.#mergesFileCase ? FILE_CASE_RAW_PATH_FIX : FILE_CASE_STRICT_FIX}`
      )
    }

    file.path = normalizedPath
    this.#files.set(normalizedPath, file)

    return file
  }

  /**
   * Registers JSON content for output to a file.
   *
   * @experimental This method is experimental and may change in future versions
   * @param args - Registration arguments with destination path and JSON content
   */
  registerJson({ destinationPath, json }: RegisterJsonArgs) {
    const currentFile =
      this.getFile(destinationPath) ??
      this.addFile(new JsonFile({ path: destinationPath, content: {} }))

    invariant(
      currentFile instanceof JsonFile,
      `File at "${destinationPath}" is not a "JsonFile" type`
    )

    currentFile.content = json
  }

  /**
   * Registers Markdown content for output to a file.
   *
   * The Markdown counterpart of {@link registerJson} — create-or-replace, last
   * write wins. The `markdown` is any {@link Stringable} (typically a composed
   * snippet tree), rendered verbatim into a {@link MarkdownFile}.
   *
   * @experimental This method is experimental and may change in future versions
   */
  registerMarkdown({ destinationPath, markdown }: RegisterMarkdownArgs) {
    const currentFile =
      this.getFile(destinationPath) ??
      this.addFile(new MarkdownFile({ path: destinationPath, content: '' }))

    invariant(
      currentFile instanceof MarkdownFile,
      `File at "${destinationPath}" is not a "MarkdownFile" type`
    )

    currentFile.content = markdown
  }

  /**
   * Insert supplied `imports` and `definitions` into file at `destinationPath`.
   *
   * If an import from a specified module already exists in the file, the
   * import names are appended to the existing import.
   *
   * Definitions will only be added if there is not already a definition with
   * the same name in the file.
   *
   * @mutates this.files
   */
  register({
    imports = [],
    reExports = [],
    definitions,
    custom,
    destinationPath,
    into
  }: ContextRegisterArgs) {
    const currentFile = this.getFile(destinationPath)

    // `register` never creates files — it speaks pure data and the engine
    // never names a file class. Callers pre-create the destination file
    // through their language (the lang package's register function, the
    // Drivers' ensureFile); reaching a file-miss here is a bug at the
    // caller.
    invariant(
      currentFile,
      () =>
        `Cannot register into '${destinationPath}' — the file does not exist. ` +
        `Pre-create it through your lang (its register function does this).`
    )

    // `custom` is language-neutral — it lives on `FileBase`, so any file
    // (code or not, e.g. a JSON/Markdown file) can receive it. Last
    // write wins; a write of `undefined` or `nothing` changes nothing.
    currentFile.custom = Maybe.fromUndefined(custom).or(currentFile.custom)

    // Definitions, imports, and re-exports — and their duplication/merge
    // policy — are code-file concerns owned by the language subclass.
    // `JsonFile` (no definitions/imports) is skipped by the guard.
    if (currentFile instanceof CodeFileBase) {
      // Definitions may land in the file's Index or in an Index inside it;
      // imports, re-exports and `custom` are always the file's. Resolved
      // only when a definition is actually placed — `into` alongside
      // imports alone must not throw for an Index nothing needed. The
      // test is the same one the loop below applies: the array is
      // `(DefinitionBase | undefined)[]`, so a non-zero length is not
      // proof that anything lands.
      const placesADefinition = definitions?.some(definition => definition !== undefined) ?? false

      const place =
        into === undefined || !placesADefinition
          ? currentFile
          : this.#toIndex(currentFile, into, currentFile.path)

      definitions?.forEach(definition => {
        if (definition) {
          place.addDefinition(definition)
        }
      })

      if (imports.length > 0) {
        currentFile.addImports(imports)
      }

      if (reExports.length > 0) {
        currentFile.addReExports(reExports)
      }
    }
  }

  /**
   * `insert` for an operation. It takes the name and the export path from
   * the projection, registers the definition or uses the one it has, and
   * adds an import to `destinationPath` when that is another file.
   */
  #insertOperation<
    V extends GeneratedValue,
    EnrichmentType = undefined,
    ProjectionOptions = undefined
  >(args: InsertOperationArgs<V, EnrichmentType, ProjectionOptions>): Inserted<V, EnrichmentType> {
    // The Driver defaults `variant` and `noExport` and reads the caller's
    // options off the call.
    const entry = this.#findOperationEntry<EnrichmentType>(args.projection.id)
    const { settings, definition } = new OasOperationDriver({ ...args, context: this, entry })

    return new Inserted({ settings, definition })
  }

  /** The definition of a webhook projection, as `#insertOperation` gives that of an operation. */
  #insertWebhook<
    V extends GeneratedValue,
    EnrichmentType = undefined,
    ProjectionOptions = undefined
  >(args: InsertWebhookArgs<V, EnrichmentType, ProjectionOptions>): Inserted<V, EnrichmentType> {
    const { settings, definition } = new WebhookDriver({ ...args, context: this })

    return new Inserted({ settings, definition })
  }

  /**
   * The entry of the stack with this id. A host can key its map by any name
   * (`{ models: modelEntry }`), so an entry is found by its own id, never by
   * the key of the host's map.
   *
   * @throws when no entry in the stack has this id.
   */
  #findEntry<EnrichmentType>(generatorId: string): GeneratorEntry<EnrichmentType> {
    const entries = Object.values(this.toGeneratorConfigMap<EnrichmentType>())
    const entry = entries.find(({ id }) => id === generatorId)

    if (entry === undefined) {
      throw new Error(toMissingEntryMessage(generatorId, entries.map(({ id }) => id)))
    }

    return entry
  }

  /**
   * The Index of `projection` for `params`. The first call builds it and
   * registers it in its file. Each later call with the same params gives the
   * same Index.
   *
   * @mutates this.files
   */
  insert<V extends ParamsProjectionInstance<Params> & GeneratedValue, Params = undefined>(args: InsertParamsArgs<V, Params>): Inserted<V, undefined>
  insert<V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertOasOperationArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  insert<V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertModelArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  insert<V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertWebhookArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  insert<
    Schema extends OasSchema | OasVoid,
    V extends GeneratedValue = GeneratedValue,
    EnrichmentType = undefined,
    ProjectionOptions = undefined
  >(
    args: InsertSchemaArgs<Schema, V, EnrichmentType, ProjectionOptions>
  ): InsertedSchema<Schema>
  insert(args: AnyInsertArgs): unknown {
    if ('operation' in args) {
      return this.#insertOperation(args)
    }

    if ('schema' in args) {
      return this.#insertSchema(args)
    }

    if ('ref' in args) {
      return this.#insertModelInto(args)
    }

    if ('webhook' in args) {
      return this.#insertWebhookInto(args)
    }

    return this.#insertParams(args)
  }

  /**
   * `insert` for a schema with no component. The definition goes into
   * `destinationPath` with the name `name`. The name gets a counter when a
   * model or an operation has it in the scope.
   */
  #insertSchema<Schema extends OasSchema | OasVoid, V extends GeneratedValue, EnrichmentType, ProjectionOptions>(
    { projection, schema, name: asked, destinationPath, noExport }: InsertSchemaArgs<Schema, V, EnrichmentType, ProjectionOptions>
  ): InsertedSchema<Schema> {
    const name = this.claimInlineName({ name: asked, destinationPath, lang: projection.lang, projection })
    const identifier = projection.createIdentifier(name)
    const settings = ContentSettings.empty({ identifier, exportPath: destinationPath })
    const cached = this.findDefinition({ name, exportPath: destinationPath })

    if (cached) {
      // The router of a projection gives the value for the type of the schema. Its type does not say so.
      return new Inserted({ settings, definition: cached }) as InsertedSchema<Schema>
    }

    const value = projection.schemaToValueFn({ context: this, schema, destinationPath, required: true })

    const file =
      this.getFile(destinationPath) ??
      this.addFile(projection.lang.createFile({ path: destinationPath, settings: this.settings }))

    const definition = projection.lang.toDefinition({
      context: this,
      identifier,
      value,
      noExport,
      description: nothing
    })

    this.register({ definitions: [definition], destinationPath: file.path })

    return new Inserted({ settings, definition }) as InsertedSchema<Schema>
  }

  /** `insert` for a model. A model has a file of its own: an Index holds it and imports it. */
  #insertModelInto<V extends GeneratedValue, EnrichmentType, ProjectionOptions>(
    args: InsertModelArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType> {
    const { projection, ref, index, noExport, variant } = args

    const { settings, definition } = new ModelDriver<V, EnrichmentType, ProjectionOptions>({
      context: this,
      projection,
      ref,
      noExport,
      variant,
      destinationPath: index === undefined ? args.destinationPath : toMemberImportPath(index),
      options: readProjectionOptions<ProjectionOptions>(args)
    })

    index?.addDefinition(definition)

    return new Inserted({ settings, definition })
  }

  /** `insert` for a webhook. A webhook has a file of its own: an Index holds it and imports it. */
  #insertWebhookInto<V extends GeneratedValue, EnrichmentType, ProjectionOptions>(
    args: InsertWebhookArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType> {
    const { index } = args

    const inserted = this.#insertWebhook({
      ...args,
      destinationPath: index === undefined ? args.destinationPath : toMemberImportPath(index)
    })

    index?.addDefinition(inserted.definition)

    return inserted
  }

  /** `insert` for a projection with params. */
  #insertParams<V extends ParamsProjectionInstance<Params> & GeneratedValue, Params = undefined>(
    args: InsertParamsArgs<V, Params>
  ): Inserted<V, undefined> {
    const { projection } = args
    // `undefined` is what an Index with no params has.
    const params = args.params as Params
    const settings = this.toParamsContentSettings(args)
    const identity = { name: settings.identifier.name, exportPath: settings.exportPath }
    // A definition is found by the declaration key of its identifier, as a file keeps it.
    const key = settings.identifier.declarationKey()
    // The Index that a projection with no file of its own is written in.
    const holder = this.#toHolder(projection, args.index)

    if (holder === undefined) {
      this.#keepToEnd(identity, projection.id)
    }

    const existing =
      holder === undefined
        ? findDefinitionAt({ context: this, key, exportPath: identity.exportPath })
        : holder.findDefinitions({ key })?.[0]

    if (existing !== undefined) {
      if (holder === undefined) {
        this.#holdInIndex({
          index: args.index,
          destinationPath: args.destinationPath,
          definition: existing,
          exportPath: identity.exportPath,
          lang: projection.lang
        })
      }

      if (!isParamsDefinition(existing, { projection, settings })) {
        throw new Error(
          `Registered definition mismatch: '${identity.name}' in file '${identity.exportPath}' is not the definition of this projection of '${projection.id}'.`
        )
      }

      invariant(
        isDeepEqual(existing.value.params, params),
        () =>
          `The params ${JSON.stringify(existing.value.params)} and ${JSON.stringify(params)} give one definition, '${identity.name}' in file '${identity.exportPath}'. Build its name or its path from the params.`
      )

      return new Inserted({ settings, definition: existing })
    }

    // An inline definition that the constructor makes belongs to this
    // definition, and not to the one that inserts it first.
    const value = this.whileBuilding(settings, () => new projection({ context: this, params, settings }))

    const definition = projection.lang.toDefinition({
      context: this,
      identifier: settings.identifier,
      value,
      noExport: false,
      description: nothing
    })

    if (holder !== undefined) {
      holder.addDefinition(definition)

      return new Inserted({ settings, definition })
    }

    ensureFile({ context: this, lang: projection.lang, path: identity.exportPath })

    this.register({ definitions: [definition], destinationPath: identity.exportPath })
    this.#holdInIndex({
      index: args.index,
      destinationPath: args.destinationPath,
      definition,
      exportPath: identity.exportPath,
      lang: projection.lang
    })

    return new Inserted({ settings, definition })
  }

  /**
   * Adds a definition with a file of its own to the Index that it was
   * inserted into, and imports it into the file of that Index.
   */
  #holdInIndex({ index, destinationPath, definition, exportPath, lang }: HoldInIndexArgs): void {
    // The file that uses the definition: the file of the Index, or the one the caller names.
    const usedIn = index === undefined ? destinationPath : toMemberImportPath(index)

    const importInto = toImportDestination({ context: this, exportPath, destinationPath: usedIn })

    if (importInto !== undefined) {
      this.register({
        imports: [lang.toImport({ identifier: definition.identifier, module: exportPath })],
        destinationPath: toImportFile({ context: this, lang, destination: importInto }).path
      })
    }

    index?.addDefinition(definition)
  }

  /**
   * The content settings of the Index of `projection` for `params`: its
   * identifier and its export path, as its statics give them. It builds
   * nothing.
   */
  toParamsContentSettings<V extends ParamsProjectionInstance<Params> & GeneratedValue, Params = undefined>(
    args: InsertParamsArgs<V, Params>
  ): ContentSettings {
    const { projection } = args
    // `undefined` is what an Index with no params has.
    const params = args.params as Params
    const holder = this.#toHolder(projection, args.index)

    const place =
      holder === undefined
        ? undefined
        : {
          exportPath: holder.settings.exportPath,
          indexPath: [...(holder.settings.indexPath ?? []), holder.settings.identifier]
        }

    const identity = this.#toIndexIdentity(projection, params, place)

    return new ContentSettings({
      identifier: projection.lang.toIdentifier({
        name: identity.name,
        ...projection.toIdentifierType({ params }, this)
      }),
      exportPath: identity.exportPath,
      enrichments: undefined,
      variant: DEFAULT_VARIANT,
      indexPath: place?.indexPath,
      counter: identity.counter
    })
  }

  /** The Index that holds a projection with no file of its own. A projection with a file has none. */
  #toHolder(projection: ParamsProjectionStatics<never>, index: IndexTarget | undefined): IndexTarget | undefined {
    if (projection.hasFile !== false) {
      return undefined
    }

    invariant(
      index !== undefined,
      () => `A projection of '${projection.id}' has no file of its own. Insert it into an Index.`
    )

    return index
  }

  /** The name and the file of a projection with params in the run: one for each class, name and place. */
  #toIndexIdentity<Params>(
    projection: ParamsProjectionStatics<Params>,
    params: Params,
    place: IndexPlace | undefined
  ): RunIdentity {
    const name = projection.toIdentifierName({ params })
    const indexNames = place?.indexPath.map(identifier => identifier.name) ?? []
    // A definition with no file of its own is in the file of its Index.
    const toPath = (given: string | undefined) =>
      place?.exportPath ??
      projection.toExportPath({ params, toWorkspacePath: this.#toWorkspacePath(projection.id), name: given })
    const exportPath = this.#toContentSettingsExportPath(toPath(undefined))
    const claimant = toIndexGeneratorKey({
      generatorId: projection.id,
      exportPath,
      path: [...indexNames, name]
    })
    const kept = this.#indexIdentities.get(claimant)

    if (kept !== undefined) {
      return kept
    }

    this.#nameDeclared()

    const identity = this.#toClaimedIdentity({
      key: claimant,
      name,
      exportPath,
      claimant,
      projection,
      indexNames,
      toPath
    })

    this.#indexIdentities.set(claimant, identity)
    this.#reportCounter(identity)

    return identity
  }

  /**
   * The ref of an insert, as the engine gives the same model to a model
   * generator: with the origin that the document states. A ref that a
   * generator makes from a name says `document` for each model.
   */
  #toInsertSubjectRef({ refName, refPath, origin }: RefParts): RefParts {
    const ref = { refName, refPath, origin }

    return this.document.type === 'oas' ? toSubjectRef(this.document.value, ref) : ref
  }

  /** The ref of the component `refName`, as the engine gives it to a model generator. */
  #toSubjectRef(refName: RefName): RefParts {
    const ref = toSchemaComponentRef(refName)

    return this.document.type === 'oas' ? toSubjectRef(this.document.value, ref) : ref
  }

  /** The entry of an operation projection. Its generator must take operations. */
  #findOperationEntry<EnrichmentType>(generatorId: string): OasOperationEntry<EnrichmentType> {
    const entry = this.#findEntry<EnrichmentType>(generatorId)

    if (entry.type !== 'oasOperation') {
      throw new Error(toWrongEntryTypeMessage({ entry, projectionType: 'oasOperation' }))
    }

    return entry
  }

  /**
   * Build content settings for an operation projection: its enrichments,
   * from the `toEnrichments` of its generator's entry, and what its statics
   * `toIdentifierName`, `toIdentifierType` and `toExportPath` give for them.
   */
  toOperationContentSettings<V extends GeneratedValue, EnrichmentType, ProjectionOptions>(
    settingsArgs: ToOperationSettingsArgs<V, EnrichmentType, ProjectionOptions>
  ): ContentSettings<EnrichmentType> {
    const variant = settingsArgs.variant ?? DEFAULT_VARIANT
    const options = readProjectionOptions<ProjectionOptions>(settingsArgs)
    const args: ToOasOperationSettingsFields<V, EnrichmentType, ProjectionOptions> = settingsArgs

    const entry = this.#findOperationEntry<EnrichmentType>(args.projection.id)

    assertInsertSupported({
      generatorId: entry.id,
      isSupported: entry.isSupported?.({ context: this, operation: args.operation, variant }),
      subject: `${args.operation.method.toUpperCase()} ${args.operation.path}`,
      variant
    })

    const enrichments = entry.toEnrichments({ context: this, operation: args.operation, variant })

    const identity = this.#toOperationIdentity({
      projection: args.projection,
      operation: args.operation,
      variant,
      enrichments,
      options,
      place:
        args.projection.hasFile === false && args.exportPath !== undefined && args.indexPath !== undefined
          ? { exportPath: args.exportPath, indexPath: args.indexPath }
          : undefined
    })

    this.#reportCounter(identity)

    return new ContentSettings<EnrichmentType>({
      identifier: args.projection.lang.toIdentifier({
        name: identity.name,
        ...args.projection.toIdentifierType(args.operation, this)
      }),
      // A definition in an Index has no file of its own: the Driver passes
      // its Index's, which is a finished export path (normalized, suffixed).
      exportPath: args.exportPath ?? identity.exportPath,
      enrichments,
      variant,
      indexPath: args.indexPath,
      counter: identity.counter
    })
  }

  /**
   * Build content settings for a webhook projection. Sibling of
   * {@link toOperationContentSettings}; webhooks are OAS-only, so there is no
   * protocol discrimination.
   */
  toWebhookContentSettings<V extends GeneratedValue, EnrichmentType, ProjectionOptions>(
    args: ToWebhookSettingsArgs<V, EnrichmentType, ProjectionOptions>
  ): ContentSettings<EnrichmentType> {
    const variant = args.variant ?? DEFAULT_VARIANT
    const options = readProjectionOptions<ProjectionOptions>(args)

    const entry = this.#findEntry<EnrichmentType>(args.projection.id)

    if (entry.type !== 'webhook') {
      throw new Error(toWrongEntryTypeMessage({ entry, projectionType: 'webhook' }))
    }

    assertInsertSupported({
      generatorId: entry.id,
      isSupported: entry.isSupported?.({ context: this, webhook: args.webhook, variant }),
      subject: `webhook '${args.webhook.name}' (${args.webhook.method.toUpperCase()})`,
      variant
    })

    const enrichments = entry.toEnrichments({ context: this, webhook: args.webhook, variant })

    return new ContentSettings<EnrichmentType>({
      identifier: args.projection.lang.toIdentifier({
        name: args.projection.toIdentifierName({
          webhook: args.webhook,
          enrichments,
          variant,
          options
        }),
        ...args.projection.toIdentifierType(args.webhook, this)
      }),
      exportPath: this.#toContentSettingsExportPath(
        args.projection.toExportPath({
          webhook: args.webhook,
          toWorkspacePath: this.#toWorkspacePath(args.projection.id),
          enrichments,
          variant,
          options
        })
      ),
      enrichments,
      variant
    })
  }

  /**
   * Build content settings for a model projection by calling its statics
   * `toIdentifierName` (pure, for the name) + `toIdentifierType`
   * (context-aware, for type/typeName/exported) and `toExportPath` with
   * the enrichments of the given `ref` and `variant`, from the
   * `toEnrichments` of its generator's entry. The full identifier is
   * assembled through the projection's language (`lang.toIdentifier`).
   *
   * With no projection options, `toIdentifierName` and `toExportPath` are
   * asked once in a run for each projection, ref and variant.
   */
  toModelContentSettings<V extends GeneratedValue, EnrichmentType, ProjectionOptions>(
    args: BuildModelSettingsArgs<V, EnrichmentType, ProjectionOptions>
  ): ContentSettings<EnrichmentType> {
    const { ref, projection, variant = DEFAULT_VARIANT } = args
    const options = readProjectionOptions<ProjectionOptions>(args)
    const entry = this.#findEntry<EnrichmentType>(projection.id)

    if (entry.type !== 'model') {
      throw new Error(toWrongEntryTypeMessage({ entry, projectionType: 'model' }))
    }

    assertInsertSupported({
      generatorId: entry.id,
      isSupported: entry.isSupported?.({ context: this, ref: this.#toInsertSubjectRef(ref), variant }),
      subject: `model '${ref.refName}'`,
      variant
    })

    const enrichments = entry.toEnrichments({ context: this, ref, variant })

    const identity = this.#toModelIdentity({
      projection,
      ref,
      variant,
      options,
      toName: () => projection.toIdentifierName({ ref, enrichments, variant, options }),
      toPath: name =>
        projection.toExportPath({
          ref,
          toWorkspacePath: this.#toWorkspacePath(projection.id),
          enrichments,
          variant,
          options,
          name
        })
    })

    this.#reportCounter(identity)

    return new ContentSettings<EnrichmentType>({
      identifier: projection.lang.toIdentifier({
        name: identity.name,
        ...projection.toIdentifierType(ref, this)
      }),
      exportPath: identity.exportPath,
      enrichments,
      variant,
      counter: identity.counter
    })
  }

  /**
   * The name and the file of a model in the run.
   *
   * A model is referred to many times in a run, and its name and its export
   * path are the same each time: they come from the ref, the enrichments and
   * the variant. With options they can differ, so only a call with no options
   * is kept.
   */
  #toModelIdentity(args: ToModelIdentityArgs): RunIdentity {
    return this.#toIdentity({
      projection: args.projection,
      key: args.options === undefined ? toModelIdentityKey(args) : undefined,
      nameAll: () => this.#nameComponentModels(args.projection),
      toBase: () => this.#toModelBase(args)
    })
  }

  /**
   * The name and the file of an operation in the run: one for each
   * projection class, operation, variant and Index that it is written in. A
   * name with options is not kept.
   */
  #toOperationIdentity(args: ToOperationIdentityArgs): RunIdentity {
    const { projection, operation, variant, options, place } = args

    const identity = this.#toIdentity({
      projection,
      key: options === undefined ? toOperationIdentityKey(args) : undefined,
      nameAll: () => this.#nameOperations(projection),
      toBase: () => this.#toOperationBase(args)
    })

    // The static `toIdentifierName` does not say which Index it asks about:
    // it gets the name from the first one (`findOperationName`).
    const key = toOperationIdentityKey({ operation, variant })

    if (options === undefined && place !== undefined && !this.#identities.get(projection)?.has(key)) {
      this.#keepIdentity({ projection, key, identity })
    }

    return identity
  }

  /**
   * The identity the run keeps under `key`, or a new one. With a key, the
   * run first names what it can name from the document (`nameAll`). With no
   * key the identity is not kept.
   */
  #toIdentity({ projection, key, nameAll, toBase }: ToIdentityArgs): RunIdentity {
    if (key === undefined) {
      return this.#toClaimedIdentity(toBase())
    }

    nameAll()

    const kept = this.#identities.get(projection)?.get(key)

    if (kept !== undefined) {
      return kept
    }

    const identity = this.#toClaimedIdentity(toBase())

    this.#keepIdentity({ projection, key, identity })

    return identity
  }

  /**
   * A model as its generator names it. The run asks for the name this way,
   * and then gives the model its name in the run.
   */
  #toModelBase({ projection, ref, variant, toName, toPath }: ToModelBaseArgs): BaseIdentity {
    const base = withBaseNames(() => ({ name: toName(), exportPath: toPath(undefined) }))

    return {
      key: toModelIdentityKey({ ref, variant }),
      name: base.name,
      exportPath: this.#toContentSettingsExportPath(base.exportPath),
      claimant: toModelGeneratorKey({ generatorId: projection.id, ref, variant }),
      projection,
      indexNames: [],
      toPath
    }
  }

  /**
   * An operation as its generator names it. The claimant is the key of the
   * definition: one for each operation, or one for all the operations of an
   * Index, which is thus one definition with one name.
   */
  #toOperationBase(args: ToOperationIdentityArgs): BaseIdentity {
    const { projection, operation, variant, enrichments, options, place } = args
    // A definition with no file of its own is in the file of its Index.
    const toPath = (name: string | undefined) =>
      place !== undefined ? place.exportPath : projection.toExportPath({
        operation,
        toWorkspacePath: this.#toWorkspacePath(projection.id),
        enrichments,
        variant,
        options,
        name
      })

    const base = withBaseNames(() => ({
      name: projection.toIdentifierName({ operation, enrichments, variant, options }),
      exportPath: toPath(undefined),
      indexNames: place?.indexPath.map(identifier => identifier.name) ?? []
    }))

    const exportPath = this.#toContentSettingsExportPath(base.exportPath)

    // The key of an Index reads the name, the file and the Indexes that lead to it.
    const settings = new ContentSettings({
      identifier: new IdentifierBase({ name: base.name }),
      exportPath,
      enrichments,
      variant,
      indexPath: base.indexNames.map(name => new IdentifierBase({ name }))
    })

    return {
      key: toOperationIdentityKey({ operation, variant, place }),
      name: base.name,
      exportPath,
      claimant:
        projection.toGeneratorKey?.({ operation, settings }) ??
        toOasOperationGeneratorKey({ generatorId: projection.id, operation, variant }),
      projection,
      indexNames: base.indexNames,
      toPath
    }
  }

  #keepIdentity({ projection, key, identity }: KeepIdentityArgs): void {
    const byKey = this.#identities.get(projection) ?? new Map<string, RunIdentity>()

    byKey.set(key, identity)
    this.#identities.set(projection, byKey)
  }

  /** Whether the second definition that claims a name gets a counter: `settings.generate.deduplicate`. */
  get #countsNames(): boolean {
    return this.settings.generate.deduplicate !== 'none'
  }

  /**
   * The name that `base` can get for a counter, with its file. `1` is the
   * name it asks for. A higher counter is that name with the counter, and
   * the file that the generator gives for that name.
   */
  #toCandidate(base: BaseIdentity, counter: number): RunCandidate {
    if (counter === 1) {
      return this.#toCandidateAt(base, { name: base.name, exportPath: base.exportPath })
    }

    const name = `${base.name}${counter}`
    const exportPath = withBaseNames(() => base.toPath(name))

    return this.#toCandidateAt(base, {
      name,
      exportPath: this.#toContentSettingsExportPath(exportPath)
    })
  }

  /**
   * What a name needs to be free: no other definition has the name in its
   * scope and, in a language whose file holds one declaration, no other
   * definition has the file.
   */
  #toCandidateAt(base: BaseIdentity, { name, exportPath }: CandidatePlace): RunCandidate {
    const { lang } = base.projection
    const inIndex = base.indexNames.length > 0

    const scope = inIndex
      ? `${exportPath}#${base.indexNames.join('.')}`
      : (lang.toNameScope?.({ path: exportPath }) ?? exportPath)

    // A counter moves the file only when the generator builds its path from the name.
    const holdsFile =
      lang.oneDeclarationPerFile === true &&
      !inIndex &&
      (name === base.name || exportPath !== base.exportPath)

    return {
      name,
      exportPath,
      slots: [
        { scope, name },
        ...(holdsFile ? [{ scope: FILE_SCOPE, name: this.#toFileName(exportPath) }] : [])
      ]
    }
  }

  /** A file as `settings.generate.fileCase` compares it: with `merge`, two paths that differ only in case are one file. */
  #toFileName(path: WorkspacePath): string {
    return this.#mergesFileCase ? toFoldedPath(path) : path
  }

  /**
   * The definition's name in the run: the name it asks for, or that name
   * with a counter when another definition has it in the scope. The same
   * definition gets the same name each time.
   */
  #toClaimedIdentity(base: BaseIdentity): RunIdentity {
    if (!this.#countsNames) {
      return { name: base.name, exportPath: base.exportPath }
    }

    const { candidate, counter, clash } = this.#nameClaims.claim({
      claimant: base.claimant,
      toCandidate: (next: number) => this.#toCandidate(base, next)
    })

    return {
      name: candidate.name,
      exportPath: candidate.exportPath,
      counter: counter === 1 ? undefined : counter,
      counted:
        clash === undefined
          ? undefined
          : { claimant: base.claimant, heldBy: clash.heldBy, clash: toClashText(clash.slot, base) }
    }
  }

  /** Gives `base` the name it asks for when no other definition has it, and says whether it did. */
  #takeName({ projection, base }: NamedBase): boolean {
    const took = this.#nameClaims.take({
      claimant: base.claimant,
      candidate: this.#toCandidate(base, 1)
    })

    if (took) {
      this.#keepIdentity({
        projection,
        key: base.key,
        identity: { name: base.name, exportPath: base.exportPath }
      })
    }

    return took
  }

  /** Gives each definition that did not get the name it asks for the first counter that is free. */
  #nameContested(contested: NamedBase[]): void {
    contested.forEach(({ projection, base }) => {
      this.#keepIdentity({ projection, key: base.key, identity: this.#toClaimedIdentity(base) })
    })
  }

  /**
   * Names the definitions of every projection class that an entry of the run
   * declares, the first time the run names anything: the component models of
   * each model projection, in the order of the stack, then the operations of
   * each operation projection ({@link #nameOperations}). Inline definitions
   * are named after this, so a model or an operation that the document lists
   * always keeps its name, whichever kind of definition a run gets to first.
   *
   * A generator that `settings.skip` names whole runs no subject and claims
   * no name here. A class that no entry declares is named at its first use.
   */
  #nameDeclared(): void {
    if (this.#namedDeclared || !this.#countsNames) {
      return
    }

    this.#namedDeclared = true

    this.#toDeclaredProjections()
      .filter(each => !isNamedOperationProjection(each))
      .filter(isNamedModelProjection)
      .forEach(projection => this.#nameComponentModels(projection))

    this.#nameOperations(undefined)
  }

  /** The projection classes that the entries of the run declare, without those of a generator that `settings.skip` names whole. */
  #toDeclaredProjections(): unknown[] {
    const skipped = this.settings.skip

    return Object.values(this.toGeneratorConfigMap())
      .filter(({ id }) => !skipped.includes(id))
      .flatMap(entry => entry.projections ?? [])
      .filter(projection => !skipped.includes(projection.id))
  }

  /**
   * Gives each component model of `projection` its name, for each of its
   * variants, in the order of the document, the first time the run names a
   * model of the projection.
   *
   * The names then come from the document and not from the order in which a
   * run gets to the models: a run that gives each file when it is complete
   * names them as any other run does, a model keeps the name it asks for when
   * no model before it asks for the same, and a naming static has the name of
   * a model before the model is built.
   *
   * A model whose statics or enrichments throw is left out: the run reports
   * the fault when it gets to the model.
   */
  #nameComponentModels(projection: NamedModelProjection): void {
    this.#nameDeclared()

    if (!this.#countsNames || this.#namedProjections.has(projection)) {
      return
    }

    this.#namedProjections.add(projection)

    const entry = Object.values(this.toGeneratorConfigMap()).find(({ id }) => id === projection.id)

    if (entry?.type !== 'model') {
      return
    }

    // The reads are not the run's: a model that the run never builds must not
    // make its enrichments look used.
    // A document with no fields yet has no component models to name.
    const refNames = tryOrUndefined(() => this.#schemaRefNames()) ?? []

    const bases = this.#enrichmentAudit.withoutRecording(() =>
      refNames.flatMap(refName => {
        const ref = this.#toSubjectRef(refName)

        // Each variant the run takes for the model, as `#runSubjects` reads them.
        const variants =
          tryOrUndefined(() =>
            toVariantList({
              opEnrichments: this.readEnrichment([projection.id, toModelKey(ref)]),
              generatorId: projection.id,
              operationLabel: refName
            })
          ) ?? []

        return variants.flatMap(variant => {
          const base = tryOrUndefined(() => {
            const enrichments = entry.toEnrichments({ context: this, ref, variant })

            return this.#toModelBase({
              projection,
              ref,
              variant,
              toName: () => projection.toIdentifierName({ ref, enrichments, variant }),
              toPath: name =>
                projection.toExportPath({
                  ref,
                  toWorkspacePath: this.#toWorkspacePath(projection.id),
                  enrichments,
                  variant,
                  name
                })
            })
          })

          return base === undefined ? [] : [{ projection, base }]
        })
      })
    )

    // Each model first takes the name it asks for, when that name is free. A
    // counter thus never gets the name that a later model asks for.
    this.#nameContested(bases.filter(named => !this.#takeName(named)))
  }

  /**
   * Gives each operation of the document its name, the first time the run
   * names an operation: for `projection` and for each operation projection
   * class that an entry declares, for each variant.
   *
   * Only an operation that the generator takes gets a name here: one that
   * its `isSupported` accepts and that `include` and `skip` do not leave
   * out. A generator that writes one definition for many operations gives
   * each of them the same name, and inserts the definition for the first
   * operation it takes. That operation must have the name with no counter.
   *
   * The order is the document's: `paths`, then the methods of a path, then
   * the classes in the order of the stack. So the names do not depend on the
   * order in which a run gets to the operations, as for a model
   * ({@link #nameComponentModels}). One walk names every declared class: a
   * run that builds its operations on read builds each one time for this.
   *
   * An operation whose statics or enrichments throw is left out: the run
   * reports the fault when it gets to the operation.
   */
  #nameOperations(projection: NamedOperationProjection | undefined): void {
    this.#nameDeclared()

    if (!this.#countsNames || (projection !== undefined && this.#namedProjections.has(projection))) {
      return
    }

    const named = this.#toUnnamedOperationProjections(projection)
    const contested: NamedBase[] = []

    if (projection !== undefined) {
      this.#namedProjections.add(projection)
    }

    named.forEach(each => this.#namedProjections.add(each.projection))

    if (named.length === 0) {
      return
    }

    // The reads are not the run's, as for a model. Only an operation that
    // does not get the name it asks for is kept until the walk is done.
    this.#enrichmentAudit.withoutRecording(() =>
      this.#eachOperation(operation => {
        named
          .flatMap(each => this.#toOperationBases(each, operation))
          .filter(base => !this.#takeName(base))
          .forEach(base => contested.push(base))
      })
    )

    this.#nameContested(contested)
  }

  /** `projection` and each operation projection class that an entry declares, when the run has not named its operations, with its entry. */
  #toUnnamedOperationProjections(projection: NamedOperationProjection | undefined): OperationNaming[] {
    const entries = Object.values(this.toGeneratorConfigMap())
    const classes: KeyedOperationProjection[] = this.#toDeclaredProjections().filter(isNamedOperationProjection)

    return [...new Set([...classes, ...(projection === undefined ? [] : [projection])])]
      .filter(each => !this.#namedProjections.has(each))
      .flatMap(each => {
        const entry = entries.find(({ id }) => id === each.id)

        return entry?.type === 'oasOperation'
          ? [{ projection: each, entry, filters: this.#toPathFilters(entry.id) }]
          : []
      })
  }

  /** The operations that `settings.include` and `settings.skip` name for a generator, as `#runGenerator` reads them. */
  #toPathFilters(generatorId: string): SubjectFilters<IncludePaths | SkipPaths> {
    return {
      include: toIncludePaths(toGeneratorFilter(this.settings.include, generatorId), generatorId),
      skip: toSkipPaths(toGeneratorFilter(this.settings.skip, generatorId), generatorId)
    }
  }

  /**
   * @internal
   * `issues`, with `leftOut: true` on each error at or below one operation
   * or webhook that no entry of the stack takes. `isSupported` is not asked:
   * a generator with no filter takes the operation.
   */
  markLeftOut(issues: readonly ParseIssue[]): ParseIssue[] {
    const entries: GeneratorEntry[] = Object.values(this.toGeneratorConfigMap())
    const active = entries
      .filter(({ id }) => !this.settings.skip.includes(id))
      .map(({ id, type }) => ({ type, filters: this.#toPathFilters(id) }))

    const isTaken = ({ type, path, method }: IssuePlace): boolean =>
      active.some(entry => {
        const { include, skip } = entry.filters
        const isIncluded =
          include === undefined || toNamedVariants({ paths: include, path, method }) !== undefined
        const isSkipped = toNamedVariants({ paths: skip, path, method })?.length === 0

        return entry.type === type && isIncluded && !isSkipped
      })

    return issues.map(issue => {
      if (issue.level !== 'error') {
        return issue
      }

      const place = toIssuePlace(issue.location)

      return place === undefined || isTaken(place) ? issue : { ...issue, leftOut: true }
    })
  }

  /**
   * Whether the generator of `naming` takes the operation and the variant:
   * what `#runSubjects` asks before it calls `transform`. An operation that
   * the generator does not take claims no name.
   */
  #takesOperation({ entry, filters }: OperationNaming, operation: OasOperation, variant: string): boolean {
    const subject = new OasOperationSubject(operation)

    const isLeftOut =
      (filters.include !== undefined && !subject.matches(filters.include, variant)) ||
      subject.matches(filters.skip, variant)

    return !isLeftOut && tryOrUndefined(() => entry.isSupported({ operation, context: this, variant })) === true
  }

  /** One operation as `projection` names it, for each variant the run takes for it, as `#runSubjects` reads them. */
  #toOperationBases(naming: OperationNaming, operation: OasOperation): NamedBase[] {
    const { projection, entry } = naming

    const variants =
      tryOrUndefined(() =>
        toVariantList({
          opEnrichments: this.readEnrichment([projection.id, operation.path, operation.method]),
          generatorId: projection.id,
          operationLabel: `${operation.method.toUpperCase()} ${operation.path}`
        })
      ) ?? []

    return variants.filter(variant => this.#takesOperation(naming, operation, variant)).flatMap(variant => {
      const base = tryOrUndefined(() =>
        this.#toOperationBase({
          projection,
          operation,
          variant,
          options: undefined,
          enrichments: entry.toEnrichments({ context: this, operation, variant })
        })
      )

      return base === undefined ? [] : [{ projection, base }]
    })
  }

  /**
   * Calls `fn` with each operation of the document, in the order of the
   * document. A run that builds its operations on read builds each for the
   * call and keeps none. A document with no fields yet has no operations.
   */
  #eachOperation(fn: (operation: OasOperation) => void): void {
    if (this.#builtOnRead !== undefined) {
      this.#builtOnRead.eachOperation(fn)
      return
    }

    const operations = tryOrUndefined(() => this.document.value.operations) ?? []

    operations.forEach(fn)
  }

  /** Reports a `toEnrichmentDefaults` that threw, one time for each generator: it can throw for every subject. */
  #reportFailedDefaults(generatorId: string, error: unknown): void {
    const location = `toEnrichmentDefaults:generate:${generatorId}`

    if (this.issues.some(issue => issue.location === location)) {
      return
    }

    const cause = toSerializedError(error)
    const message = `${generatorId} could not give its enrichment defaults: ${cause.message}`

    this.issues.push({ protocol: 'oas', level: 'error', type: 'RUN_FAILED', location, message, cause })
  }

  /** Reports a name with a counter, the first time the run uses the definition. */
  #reportCounter(identity: RunIdentity): void {
    const { counted } = identity

    if (counted === undefined || this.#reportedCounters.has(identity)) {
      return
    }

    this.#reportedCounters.add(identity)
    this.issues.push({
      protocol: 'oas',
      level: 'warning',
      type: 'DUPLICATE_NAME',
      location: counted.claimant,
      message: `'${counted.claimant}' and '${counted.heldBy}' both have ${counted.clash}, so '${counted.claimant}' has the name '${identity.name}'. ${DUPLICATE_NAME_FIX}`
    })
  }

  /**
   * @internal
   * Calls `construct` while the definition of `settings` is built. An inline
   * definition that is made in the call belongs to that definition:
   * {@link claimInlineName}.
   */
  whileBuilding<Result>({ identifier, counter }: BuildingSettings, construct: () => Result): Result {
    this.#building.push({ name: identifier.name, counter })

    try {
      return construct()
    } finally {
      this.#building.pop()
    }
  }

  /**
   * The name in the run of a definition that a generator names itself: an
   * inline schema. Call it before you make the identifier, with the name
   * you ask for, and use the name it returns.
   *
   * Two rules give the name, and neither reads the order in which a run gets
   * to the definitions:
   *
   * - The definition that is built now has a counter: the inline definition
   *   gets the same counter. The inline schemas of `createOrders2` thus do
   *   not get the names of the inline schemas of `createOrders`. A name that
   *   holds the name of that definition (`createOrders2Body`, in any case)
   *   has the counter already and gets no other.
   * - A model or an operation has the name in the scope: the inline
   *   definition gets the first counter that none of them has, and the run
   *   adds a `DUPLICATE_NAME` warning. The run names the models and the
   *   operations of every declared projection class before any inline
   *   definition, and the component models of `projection`, or else of the
   *   model that is built now, too, so they always keep their names.
   *
   * Two inline schemas that ask for one name in one scope get that one name:
   * the run knows them only when it gets to them, so no order of the
   * document can give one of them a counter. The caller decides what that
   * is, as before. With `settings.generate.deduplicate: none` the name is
   * returned as it is.
   */
  claimInlineName({ name, destinationPath, lang, projection }: ClaimInlineNameArgs): string {
    if (!this.#countsNames) {
      return name
    }

    const model = projection ?? this.pendingStack.at(-1)?.projection

    this.#nameDeclared()

    if (isNamedModelProjection(model)) {
      this.#nameComponentModels(model)
    }

    const asked = toInlineAsked(name, this.#building.at(-1))
    const path = this.#toInlinePath(destinationPath)
    const scope = lang.toNameScope?.({ path }) ?? path

    const { candidate, clash } = this.#nameClaims.claim({
      claimant: INLINE_CLAIMANT,
      toCandidate: (next: number) => {
        const candidateName = next === 1 ? asked : `${asked}${next}`

        return { name: candidateName, slots: [{ scope, name: candidateName }] }
      }
    })

    if (clash !== undefined) {
      this.issues.push({
        protocol: 'oas',
        level: 'warning',
        type: 'DUPLICATE_NAME',
        location: clash.heldBy,
        message: `An inline definition and '${clash.heldBy}' both have the name '${asked}' in '${scope}', so the inline definition has the name '${candidate.name}'. ${DUPLICATE_NAME_FIX}`
      })
    }

    return candidate.name
  }

  /** The file of an inline definition as the run spells it. A generator gives the same path many times, so each is worked out once. */
  #toInlinePath(destinationPath: WorkspacePath): WorkspacePath {
    const kept = this.#inlinePaths.get(destinationPath)

    if (kept !== undefined) {
      return kept
    }

    const path = this.#toKeptPath(destinationPath)

    this.#inlinePaths.set(destinationPath, path)

    return path
  }

  /**
   * @internal
   * The name the run gave a model, for a naming static that a generator
   * calls: {@link ActiveRun}. `undefined` when the run has not named the
   * model: a name with options, or a model that is no component and that the
   * run has not got to.
   */
  findModelName({ projection, ref, variant, options }: ModelNameArgs): string | undefined {
    if (options !== undefined) {
      return undefined
    }

    this.#nameComponentModels(projection)

    return this.#identities.get(projection)?.get(toModelIdentityKey({ ref, variant }))?.name
  }

  /**
   * @internal
   * The name the run gave an operation, for a naming static that a generator
   * calls: {@link ActiveRun}. `undefined` for a name with options, and while
   * the run names the operations.
   */
  findOperationName(args: OperationNameArgs): string | undefined {
    if (args.options !== undefined) {
      return undefined
    }

    this.#nameOperations(args.projection)

    return this.#identities.get(args.projection)?.get(toOperationIdentityKey(args))?.name
  }

  /**
   * Perform one lookup of a model's schema: a component by `refName`, or,
   * with a `refPath` other than `#/components/schemas`, the ref target the
   * parser kept under its whole pointer.
   * @param ref - The model's ref; an `OasRef<'schema'>` fits as it is
   * @returns Matching schema or ref
   * @throws {DanglingRefError} when no schema is found there
   */
  resolveSchemaRefOnce(ref: RefParts): OasSchema | OasRef<'schema'> {
    const { refName, refPath } = ref

    const document = this.document.value
    const component = isDefaultRefPath({ refPath, refType: 'schema' })
      ? document.components.schemas[refName]
      : document.toRefTarget(toRefPointer({ refName, refPath }))

    // The parser keeps ref targets of every kind; a model is built only from a schema.
    if (component === undefined || !isSchemaEntry(component)) {
      throw new DanglingRefError(toModelKey(ref), { remote: isRemoteRefPath(refPath) })
    }

    const target = component.resolveOnce()

    // One step, with what the component adds next to its reference
    // (`{ allOf: [{ $ref: Name }], maxLength: 10, nullable: true }`)
    // applied to a copy: the model is the target at this site. When the
    // step is itself a reference, the copy is a reference, and the
    // model's router decides whether it renders inline or by name.
    return component.isRef() && component.hasSiblings() ? target.clone(component) : target
  }

  /**
   * Check if definition name `name` in file with path `exportPath`
   * has already been created and registered.
   *
   * @param { name, exportPath }
   * @returns Matching definition if found or `undefined` otherwise
   */
  findDefinition({ name, key, exportPath, into }: FindDefinitionArgs): DefinitionBase | undefined {
    // Pure lookup — no file is created on a miss. Definitions live on the
    // code-file subclass, so narrow; a non-code file (`JsonFile`) has none.
    // The cache wants the single primary for the name → first match.
    const file = this.getFile(exportPath)

    if (!(file instanceof CodeFileBase)) {
      return undefined
    }

    // Resolve the place, then ask it once — the same two steps `register`
    // takes. A miss on the Index is a miss on the definition: nothing is
    // created here, and a definition cannot exist before the Index holding
    // it.
    const place = into === undefined ? file : this.#findIndex(file, into)

    return place?.findDefinitions({ name, key })?.[0]
  }

  /**
   * The Index `into` leads to from `file`, or `undefined` when a step is
   * absent or is not an Index — the read-path counterpart of
   * {@link GenerateContext.#toIndex}, which throws on both.
   */
  #findIndex(file: CodeFileBase, into: IndexPath): Index | undefined {
    return into.reduce<Index | undefined>((place, step) => {
      const definition = place && findStep(place, step)

      return definition && isIndex(definition.value) ? definition.value : undefined
    }, file)
  }

  /**
   * Resolve the Index `into` leads to from `file` as an insertion target.
   *
   * Throws rather than falling back to the file: a definition silently
   * landing beside its intended Index instead of inside it is a rendering
   * difference no test would attribute to this call.
   */
  #toIndex(file: CodeFileBase, into: IndexPath, path: string): Index {
    return into.reduce<Index>((place, step, position) => {
      const definition = findStep(place, step)
      const text = toIndexPathText(into.slice(0, position + 1))

      invariant(
        definition,
        `Cannot register into '${text}' in '${path}' — no declaration of that name exists. ` +
          `Insert the Index before the definitions in it, or look it up with findDefinition first.`
      )

      invariant(
        isIndex(definition.value),
        `Cannot register into '${text}' in '${path}' — that declaration is not an Index. ` +
          `Its value must implement addDefinition and findDefinitions.`
      )

      return definition.value
    }, file)
  }
}

/** One generator's `skip` or `include` filter for operations: path → method → variants. */
type PathsFilter = Record<string, Partial<Record<Method, string[]>>>

/** One generator's `skip` or `include` filter for models: refName → variants. */
type ModelsFilter = Record<string, string[]>

/** A `skip` or `include` object entry: generator id → its filter. */
type GeneratorFilter = Record<string, PathsFilter | ModelsFilter>

/** Variants of one subject. `[]` is every variant, so it wins a merge. */
const mergeVariants = (a: string[], b: string[]): string[] =>
  a.length === 0 || b.length === 0 ? [] : [...new Set([...a, ...b])]

/** Whether a filter is operation-shaped: its values are records of methods, not lists of variants. */
const isPathsFilter = (filter: PathsFilter | ModelsFilter): filter is PathsFilter =>
  Object.values(filter).every(value => !Array.isArray(value))

const mergePathsFilters = (a: PathsFilter, b: PathsFilter): PathsFilter =>
  Object.entries(b).reduce<PathsFilter>(
    (merged, [path, methods]) => {
      const existing = merged[path] ?? {}
      const combined = Object.entries(methods).reduce<Partial<Record<Method, string[]>>>(
        (acc, [method, variants]) => {
          if (!isMethod(method) || variants === undefined) {
            return acc
          }

          const current = acc[method]

          return {
            ...acc,
            [method]: current === undefined ? variants : mergeVariants(current, variants)
          }
        },
        { ...existing }
      )

      return { ...merged, [path]: combined }
    },
    { ...a }
  )

const mergeModelsFilters = (a: ModelsFilter, b: ModelsFilter): ModelsFilter =>
  Object.entries(b).reduce<ModelsFilter>(
    (merged, [refName, variants]) => {
      const current = merged[refName]

      return {
        ...merged,
        [refName]: current === undefined ? variants : mergeVariants(current, variants)
      }
    },
    { ...a }
  )

/** Two filters of one generator, merged. Filters of two shapes cannot merge: the first stays. */
const mergeFilters = (
  a: PathsFilter | ModelsFilter,
  b: PathsFilter | ModelsFilter
): PathsFilter | ModelsFilter => {
  if (isPathsFilter(a) && isPathsFilter(b)) {
    return mergePathsFilters(a, b)
  }

  if (!isPathsFilter(a) && !isPathsFilter(b)) {
    return mergeModelsFilters(a, b)
  }

  return a
}

/**
 * The `skip` or `include` filter of one generator: every object entry that
 * names it, merged (skmtc#330). Before, only the first entry applied, and a
 * later one was ignored with no warning. `undefined` when no entry names it.
 */
const toGeneratorFilter = (
  entries: readonly (string | GeneratorFilter)[],
  generatorId: string
): GeneratorFilter | undefined => {
  const filters = entries.flatMap(entry => {
    const filter = typeof entry === 'object' ? entry[generatorId] : undefined

    return filter === undefined ? [] : [filter]
  })
  const [first, ...rest] = filters

  return first === undefined ? undefined : { [generatorId]: rest.reduce(mergeFilters, first) }
}

const toSkipPaths = (
  skip: GeneratorFilter | undefined,
  generatorId: string
): SkipPaths | undefined => {
  const generatorSkip = skip?.[generatorId]

  // Operation-shaped entries have records-of-records at the inner
  // slot (`Record<path, Record<method, variant[]>>`); model-shaped
  // entries have records-of-arrays (`Record<refName, variant[]>`).
  // Discriminate by inner value shape. An empty record is ambiguous
  // and admitted by both helpers — each arm will see its own empty
  // filter (`{}`), which means "match nothing" in both cases.
  if (
    typeof generatorSkip === 'object' &&
    generatorSkip !== null &&
    !Array.isArray(generatorSkip)
  ) {
    const values = Object.values(generatorSkip)
    if (
      values.length === 0 ||
      values.every(v => typeof v === 'object' && v !== null && !Array.isArray(v))
    ) {
      return generatorSkip as SkipPaths
    }
  }

  return undefined
}

const toSkipModels = (
  skip: GeneratorFilter | undefined,
  generatorId: string
): SkipModelRefs | undefined => {
  const generatorSkip = skip?.[generatorId]

  // SkipModelRefs is `Record<refName, variant[]>`. The operation arm
  // entries are `Record<path, Record<method, variant[]>>` — discriminate
  // by inner value shape (arrays vs nested records). An empty record is
  // ambiguous and admitted by both helpers — see `toSkipPaths`.
  if (
    typeof generatorSkip === 'object' &&
    generatorSkip !== null &&
    !Array.isArray(generatorSkip)
  ) {
    const values = Object.values(generatorSkip)
    if (values.length === 0 || values.every(v => Array.isArray(v))) {
      return generatorSkip as SkipModelRefs
    }
  }

  return undefined
}

/**
 * Extracts the per-operation include slice for a generator, mirroring
 * {@link toSkipPaths}. Returns `undefined` when the include entry
 * isn't operation-shaped for this generator (e.g. the user passed a
 * model-shaped array or no entry at all) — the caller then treats
 * "no per-op filter active" as the semantics.
 */
const toIncludePaths = (
  include: GeneratorFilter | undefined,
  generatorId: string
): IncludePaths | undefined => {
  const generatorInclude = include?.[generatorId]

  // Same model/operation discrimination as `toSkipPaths`.
  if (
    typeof generatorInclude === 'object' &&
    generatorInclude !== null &&
    !Array.isArray(generatorInclude)
  ) {
    const values = Object.values(generatorInclude)
    if (
      values.length === 0 ||
      values.every(v => typeof v === 'object' && v !== null && !Array.isArray(v))
    ) {
      return generatorInclude as IncludePaths
    }
  }

  return undefined
}

/**
 * Extracts the per-model include slice for a generator, mirroring
 * {@link toSkipModels}. Returns `undefined` when the include entry
 * isn't model-shaped for this generator.
 */
const toIncludeModels = (
  include: GeneratorFilter | undefined,
  generatorId: string
): IncludeModelRefs | undefined => {
  const generatorInclude = include?.[generatorId]

  if (
    typeof generatorInclude === 'object' &&
    generatorInclude !== null &&
    !Array.isArray(generatorInclude)
  ) {
    const values = Object.values(generatorInclude)
    if (values.length === 0 || values.every(v => Array.isArray(v))) {
      return generatorInclude as IncludeModelRefs
    }
  }

  return undefined
}

/** Whether a ref target is a schema, or a ref to one: what a model is built from. */
const isSchemaEntry = (entry: ComponentsEntry): entry is OasSchema | OasRef<'schema'> =>
  entry.isRef() ? entry.isSchemaRef() : entry.oasType === 'schema'
