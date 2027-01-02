import * as v from 'valibot'
import type { ManifestEntry } from '@/types/Manifest.ts'
import type { ParseIssue } from '@/context/ParseIssue.ts'
import type { Preview } from '@/types/Preview.ts'
import type { ResultsItem } from '@/types/Results.ts'
import type { OpenAPIV2, OpenAPIV3, OpenAPIV3_1 } from 'openapi-types'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { DefinitionBase } from '@/dsl/Definition.ts'
import type { PendingDefinition } from '@/dsl/PendingDefinition.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasOperationProjection } from '@/dsl/operation/oas/types.ts'
import type { OasWebhook } from '@/oas/webhook/Webhook.ts'
import type { WebhookProjection } from '@/dsl/webhook/types.ts'
import type { Inserted } from '@/dsl/Inserted.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasVoid } from '@/oas/void/Void.ts'
import type { ModelProjection, NormalizedModelProjection } from '@/dsl/model/types.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { RefParts } from '@/helpers/refFns.ts'
import type { TypeSystemOutput } from '@/types/TypeSystem.ts'
import type { FileBase } from '@/dsl/FileBase.ts'
import type { WorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import type { ImportBase } from '@/dsl/ImportBase.ts'
import type { ReExportBase } from '@/dsl/ReExportBase.ts'
import type { Stringable } from '@/dsl/Stringable.ts'
import type { IdentifierPath, Index, IndexPath } from '@/dsl/Index.ts'
import type { ParamsProjection, ParamsProjectionInstance } from '@/dsl/toParamsProjectionBase.ts'
import type { RunSettings } from '@/types/Settings.ts'
import type { StackTrail } from './StackTrail.ts'
import type { SkmtcParsedDocument } from '@/types/SkmtcDocument.ts'
import type { AttributionState } from '@/types/AttributionState.ts'
import type { Logger } from '@/types/Logger.ts'
import type { LogLine } from '@/types/LogLine.ts'
import type { EnrichmentWarning } from '@/enrichments/EnrichmentWarning.ts'
import type { CaptureSink } from '@/anchors/CaptureSink.ts'
import type { Sidecar } from '@/anchors/sidecar.ts'
import type { GenerationMapEntry } from '@/anchors/generationMap.ts'
import type { ProjectionOptionsArg } from '@/types/ProjectionOptions.ts'
import type { InsertOptions } from '@/types/InsertOptions.ts'

/** Options for inserting an operation: {@link InsertOptions} under its historical name. */
export type InsertOperationOptions<ProjectionOptions = undefined> = InsertOptions<ProjectionOptions>

/**
 * Arguments of the form of `insert` for an operation.
 *
 * @template V - Generated value type
 * @template EnrichmentType - Optional enrichment data type
 * @template ProjectionOptions - The peer's caller options
 */
export type InsertOasOperationArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  /** The operation projection to insert */
  projection: OasOperationProjection<V, EnrichmentType, ProjectionOptions>
  /** The OpenAPI operation to process */
  operation: OasOperation
  /** The Index to insert into. An Index passes itself: call `insert` on the Index. */
  index?: IndexTarget
} & InsertOperationOptions<ProjectionOptions>

/** An Index as an insert sees it: where it is, and what it holds. */
export type IndexTarget = Index & { settings: ContentSettings<unknown> }

/** Arguments for `GenerateContext.insert`. `params` is left out for a projection that has none. */
export type InsertParamsArgs<V extends ParamsProjectionInstance<Params> & GeneratedValue, Params = undefined> =
  & {
    projection: ParamsProjection<V, Params>
    /** The Index to insert into. An Index passes itself: call `insert` on the Index. */
    index?: IndexTarget
    /** The file that uses the definition. It gets the import when it is another file. */
    destinationPath?: WorkspacePath
  }
  & (undefined extends Params ? { params?: Params } : { params: Params })

export type InsertOperationArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = InsertOasOperationArgs<V, EnrichmentType, ProjectionOptions>

/** Arguments of the form of `insert` for a webhook. */
export type InsertWebhookArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  /** The webhook projection to insert */
  projection: WebhookProjection<V, EnrichmentType, ProjectionOptions>
  /** The OpenAPI 3.1 webhook to process */
  webhook: OasWebhook
  /** The Index to insert into. An Index passes itself: call `insert` on the Index. */
  index?: IndexTarget
} & InsertOperationOptions<ProjectionOptions>

/** Arguments for `GenerateContext.insert` with a model projection. */
export type InsertModelArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  /** The model projection to insert */
  projection: ModelProjection<V, EnrichmentType, ProjectionOptions>
  /** The ref of the model */
  ref: RefParts
  /** The Index to insert into. An Index passes itself: call `insert` on the Index. */
  index?: IndexTarget
} & InsertModelOptions<ProjectionOptions>

/**
 * Arguments of the form of `insert` for a schema that a generator builds
 * itself, such as `operation.toParametersObject()`, or `OasVoid.empty()`
 * for a response with no content. The schema of a body or of a response
 * is a ref: insert it with `ref`.
 */
export type InsertSchemaArgs<
  Schema extends OasSchema | OasVoid,
  V extends GeneratedValue = GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  /** The model projection whose router renders the schema */
  projection: NormalizedModelProjection<V, EnrichmentType, ProjectionOptions>
  /** The schema. It has no component, so it has no name of its own. */
  schema: Schema
  /** The name of the definition */
  name: string
  /** The file that gets the definition */
  destinationPath: WorkspacePath
  /** Write the definition with no `export` */
  noExport?: boolean
}

/** What the schema form of `insert` gives: the value is what the router of the projection gives for the type of the schema. */
export type InsertedSchema<Schema extends OasSchema | OasVoid> = Inserted<TypeSystemOutput<Schema['type']>, undefined>

/**
 * `GenerateContext.insert`: one function for each kind of projection. What
 * says which definition it is goes beside the projection: `params`,
 * `operation`, `ref` or `webhook`.
 *
 * Each form gives an {@link Inserted}: the name, the file and the value of
 * the definition. `toValue()` gives the value, such as an Index to insert
 * into.
 */
export type Insert = {
  <V extends ParamsProjectionInstance<Params> & GeneratedValue, Params = undefined>(args: InsertParamsArgs<V, Params>): Inserted<V, undefined>
  <V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertOasOperationArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  <V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertModelArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  <V extends GeneratedValue, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertWebhookArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  <
    Schema extends OasSchema | OasVoid,
    V extends GeneratedValue = GeneratedValue,
    EnrichmentType = undefined,
    ProjectionOptions = undefined
  >(
    args: InsertSchemaArgs<Schema, V, EnrichmentType, ProjectionOptions>
  ): InsertedSchema<Schema>
}

/** The arguments of any one form of {@link Insert}, as its implementation reads them. */
export type AnyInsertArgs =
  | InsertParamsArgs<ParamsProjectionInstance<unknown>, unknown>
  | InsertOasOperationArgs<GeneratedValue, unknown, unknown>
  | InsertModelArgs<GeneratedValue, unknown, unknown>
  | InsertWebhookArgs<GeneratedValue, unknown, unknown>
  | InsertSchemaArgs<OasSchema | OasVoid, GeneratedValue, unknown, unknown>

/**
 * Type representing the three phases of the SKMTC pipeline.
 */
export type PhaseType = 'parse' | 'generate' | 'render'

/**
 * Options for retrieving files from the context.
 */
export type GetFileOptions = {
  /** Whether to throw an error if the file is not found */
  throwIfNotFound?: boolean
}

/**
 * Result of rendering files in the context.
 */
export type FilesRenderResult = {
  /** Map of file paths to rendered content */
  artifacts: Record<string, string>
  /** Map of file paths to metadata */
  files: Record<string, ManifestEntry>
}

/**
 * Complete result of the rendering phase including all generated content and metadata.
 */
export type RenderResult = {
  /** Map of file paths to rendered content */
  artifacts: Record<string, string>
  /** Map of file paths to metadata */
  files: Record<string, ManifestEntry>
  /** Preview data for generated content */
  previews: Record<string, Preview>
  /** Hierarchical results tracking */
  results: ResultsItem
}

/** One file of a run in steps, given when the file is complete. */
export type ArtifactStep = {
  /** The path of the file, as a key of `manifest.files`. */
  path: string
  /** The text of the file. */
  content: string
}

/**
 * Return shape of `CoreContext.toArtifacts` — the {@link RenderResult}
 * plus the parse-time {@link ParseIssue} list collected from the parse
 * context. Lives here rather than on
 * `RenderResult` because the render phase itself doesn't produce
 * parse issues; they're collected one phase earlier.
 */
export type ToArtifactsResult = RenderResult & {
  parseIssues: ParseIssue[]
  /**
   * Generate-phase enrichment warnings (see
   * {@link GenerateResult.enrichmentWarnings}). Collected one phase after
   * parse issues, so they live beside them here rather than on
   * `RenderResult`.
   */
  enrichmentWarnings: EnrichmentWarning[]
  /**
   * Per-file gen-maps sidecars. Populated only when
   * `attribution.postPass` was configured on `ToArtifactsArgs`;
   * otherwise omitted. Keys are the original file paths (the CLI
   * writes them under `<basePath>/../.skmtc/<project>/.maps/`).
   */
  sidecars?: Record<string, Sidecar>
  /**
   * Per-Definition generation-map entries gathered across every
   * sidecar. Used for reverse queries ("which files came from refName
   * X?"). Populated only when `attribution.postPass` was configured.
   */
  generationMap?: GenerationMapEntry[]
  /**
   * Cycle-safe, depth-bounded JSON serialization of the live
   * `inspectedFiles` graph (the real `Definition` / `Snippet` object tree,
   * not the rendered text). Populated only when `inspect: true` was set on
   * `ToArtifactsArgs`; otherwise omitted. Consumed by `skmtc inspect` and
   * the VS Code debugger views.
   */
  inspection?: unknown
  /**
   * The lines the run's logger received at or above the `logLevel`
   * `toArtifacts` was called with (`'WARN'` by default), in order. A
   * line logged while a subject was generated carries the subject's
   * trail, which is also its key in `results`.
   */
  logs: LogLine[]
}

/**
 * Union type representing any supported OpenAPI document version.
 */
export type AnyOasDocument = OpenAPIV2.Document | OpenAPIV3.Document | OpenAPIV3_1.Document

/**
 * Types of issues that can be encountered during OpenAPI schema parsing.
 *
 * The TS type and the valibot schema below stay in sync via the
 * `v.GenericSchema<OasIssueType>` annotation — adding a variant in one
 * place without the other fails to type-check.
 *
 * Media type issues, at most one per response or request body, from the
 * choice `toJsonContent` makes on its parsed `content`:
 *
 * - `WILDCARD_MEDIA_TYPE` (`warning`) — the body has no JSON media type
 *   (see `isJsonMediaType`) and is read from `*\/*` as JSON, since its schema
 *   there is an object, array, union, intersection or `$ref`. The document
 *   does not say the format; springdoc writes `*\/*` for every response.
 * - `NO_JSON_MEDIA_TYPE` (`debug`) — no lookup without a media type reads the
 *   body, and its keys include a range: `application/*`, or `*\/*` with a
 *   scalar schema (a text body or a file). A body with only specific
 *   non-JSON types (`multipart/form-data`, `text/plain`) logs nothing.
 *
 * `BINARY_IN_TEXT_POSITION` (`warning`) — a string with `format: binary` is
 * where the value can only be text: in a JSON, URL-encoded, XML or `text/*`
 * body or response, or in the `schema` of a parameter or of a response
 * header. The parser reads it as a plain string. When a body that can carry
 * bytes uses the same schema through a `$ref`, the string stays a file. One
 * for each string; the message names the text position.
 *
 * `SCHEMA_KEPT_AS_WRITTEN` (`warning`) — a schema with `readOnly` or
 * `writeOnly` properties has no request form and no response form: a place
 * without a side refers to it, a `$ref` points to a place below it, or a
 * discriminator names one of those properties. It is one model, with each
 * property as the document has it. One for each such schema that the form
 * of a side would change.
 *
 * `ALLOF_CONTRADICTION` (`warning`) — `allOf` members contradict, and
 * `parse.allOf: latestWins` kept the later member's keywords. One for each
 * schema; the message names the keywords.
 *
 * `ANYOF_AS_UNKNOWN` (`warning`) — `parse.anyOf: unknown` read an `anyOf`
 * of two or more members as any value. The schema keeps its other keywords.
 * One for each schema.
 *
 * `DANGLING_REF` — a `$ref` names nothing in the document: no component has
 * its name, or it is part of a loop of `$ref`s (`A` is a `$ref` to `B`, and
 * `B` to `A`). One for each place the `$ref` is written. A `warning` when `parse.danglingRefs` lists
 * the `$ref`'s kind: the ref stays, and resolving it throws
 * `DanglingRefError`; with `allOfMember` listed, a `$ref` that core merges
 * (in an `allOf`, or in a `oneOf` or `anyOf` member) is left out of the
 * merge. Otherwise (the default lists none)
 * an `error`: what holds the ref is removed, and each item that uses it gets
 * an `INVALID_DEPENDENCY_REF`.
 *
 * `REF_TYPE_MISMATCH` (`error`) — a `$ref` names a component of the wrong
 * kind, such as a request body that is a `$ref` to
 * `#/components/schemas/Pet`. One for each place the `$ref` is written. What
 * holds the ref is removed; `parse.danglingRefs` does not apply.
 *
 * `DUPLICATE_NAME` (`warning`) — in the generate phase, two models have one
 * name where the language takes it as one definition (a file, or a package),
 * and `generate.deduplicate: increment` gave the second a counter. One for
 * each model that got a counter. Its `location` is the generator key of
 * that model.
 *
 * `RUN_FAILED` (`error`) — the run itself failed outside the per-item
 * catches. Its `location` names the entry and phase, for example
 * `toArtifacts:render`.
 */
export type OasIssueType =
  | 'UNEXPECTED_PROPERTY'
  | 'MISSING_OBJECT_TYPE'
  | 'MISSING_STRING_TYPE'
  | 'MISSING_ARRAY_TYPE'
  | 'MISSING_BOOLEAN_TYPE'
  | 'MISSING_RESPONSES'
  | 'MISSING_INFO'
  | 'MISSING_PATHS'
  | 'EMPTY_PARAMETER'
  | 'MISSING_PARAMETER_SCHEMA'
  | 'MISSING_HEADER_SCHEMA'
  | 'INVALID_EXAMPLE'
  | 'INVALID_ENUM'
  | 'INVALID_DEFAULT'
  | 'INVALID_NULLABLE'
  | 'UNEXPECTED_FORMAT'
  | 'INVALID_RESPONSE'
  | 'INVALID_REQUEST_BODY'
  | 'INVALID_HEADER'
  | 'INVALID_FORMAT'
  | 'INVALID_OPERATION'
  | 'INVALID_SCHEMA'
  | 'INVALID_PARAMETER'
  | 'INVALID_SECURITY_SCHEME'
  | 'INVALID_DEPENDENCY_REF'
  | 'EXAMPLE_AND_EXAMPLES_DEFINED'
  | 'INVALID_TAG_PARENT'
  | 'INVALID_TAG'
  | 'INVALID_DESCRIPTION'
  | 'INVALID_EXTERNAL_DOCS'
  | 'UNSUPPORTED_OPERATION_METHOD'
  | 'WILDCARD_MEDIA_TYPE'
  | 'NO_JSON_MEDIA_TYPE'
  | 'BINARY_IN_TEXT_POSITION'
  | 'SCHEMA_KEPT_AS_WRITTEN'
  | 'ALLOF_CONTRADICTION'
  | 'ANYOF_AS_UNKNOWN'
  | 'DANGLING_REF'
  | 'REF_TYPE_MISMATCH'
  | 'DUPLICATE_NAME'
  | 'RUN_FAILED'

/**
 * Valibot schema for {@link OasIssueType}. The annotation gives consumers
 * the literal union (e.g. the `parseIssue` schema in `types/Manifest.ts`)
 * and lets JSR generate the declaration. It also fails to type-check when
 * the list below names a type that {@link OasIssueType} does not.
 */
export const oasIssueType: v.GenericSchema<OasIssueType> = v.union([
  v.literal('UNEXPECTED_PROPERTY'),
  v.literal('MISSING_OBJECT_TYPE'),
  v.literal('MISSING_STRING_TYPE'),
  v.literal('MISSING_ARRAY_TYPE'),
  v.literal('MISSING_BOOLEAN_TYPE'),
  v.literal('MISSING_RESPONSES'),
  v.literal('MISSING_INFO'),
  v.literal('MISSING_PATHS'),
  v.literal('EMPTY_PARAMETER'),
  v.literal('MISSING_PARAMETER_SCHEMA'),
  v.literal('MISSING_HEADER_SCHEMA'),
  v.literal('INVALID_EXAMPLE'),
  v.literal('INVALID_ENUM'),
  v.literal('INVALID_DEFAULT'),
  v.literal('INVALID_NULLABLE'),
  v.literal('UNEXPECTED_FORMAT'),
  v.literal('INVALID_RESPONSE'),
  v.literal('INVALID_REQUEST_BODY'),
  v.literal('INVALID_HEADER'),
  v.literal('INVALID_FORMAT'),
  v.literal('INVALID_OPERATION'),
  v.literal('INVALID_SCHEMA'),
  v.literal('INVALID_PARAMETER'),
  v.literal('INVALID_SECURITY_SCHEME'),
  v.literal('INVALID_DEPENDENCY_REF'),
  v.literal('EXAMPLE_AND_EXAMPLES_DEFINED'),
  v.literal('INVALID_TAG_PARENT'),
  v.literal('INVALID_TAG'),
  v.literal('INVALID_DESCRIPTION'),
  v.literal('INVALID_EXTERNAL_DOCS'),
  v.literal('UNSUPPORTED_OPERATION_METHOD'),
  v.literal('WILDCARD_MEDIA_TYPE'),
  v.literal('NO_JSON_MEDIA_TYPE'),
  v.literal('BINARY_IN_TEXT_POSITION'),
  v.literal('SCHEMA_KEPT_AS_WRITTEN'),
  v.literal('ALLOF_CONTRADICTION'),
  v.literal('ANYOF_AS_UNKNOWN'),
  v.literal('DANGLING_REF'),
  v.literal('REF_TYPE_MISMATCH'),
  v.literal('DUPLICATE_NAME'),
  v.literal('RUN_FAILED')
])

export type GenerateResult = {
  files: Map<string, FileBase>
  previews: Record<string, Preview>
  /**
   * Enrichment addressing / unknown-key warnings gathered during the
   * generate walk and finalized by the post-walk consumption audit.
   * Empty for a clean run. Warn-level and fail-open — never affects the
   * generated output.
   */
  enrichmentWarnings: EnrichmentWarning[]
}

/**
 * Arguments for registering a JSON file in the generation context.
 *
 * Used to register JSON configuration files, manifests, or other JSON
 * data that should be included in the generated output artifacts.
 */
export type RegisterJsonArgs = {
  /** The destination file path where the JSON should be written */
  destinationPath: WorkspacePath
  /** The JSON object to write to the file */
  json: Record<string, unknown>
}

/**
 * Arguments for {@link GenerateContextType.registerMarkdown}.
 *
 * Used to register a Markdown document — operation docs, a README — that should
 * be included in the generated output artifacts.
 */
export type RegisterMarkdownArgs = {
  /** The destination file path where the Markdown should be written */
  destinationPath: WorkspacePath
  /** The Markdown content to write to the file */
  markdown: Stringable
}

/**
 * The neutral arguments the engine's `context.register` speaks — **pure
 * data**, already standardised into language objects. `imports` are
 * {@link ImportBase} (each language's register function converted its own
 * concise form upstream); `definitions` are {@link DefinitionBase}. The
 * engine never sees a concise / TS-shaped import vocabulary and never
 * creates files: callers pre-create the destination file through their
 * language (the lang's register function, the Drivers), and a file-miss
 * here is a loud throw.
 */
export type ContextRegisterArgs = {
  /** Standardised imports to merge into the destination file. */
  imports?: ImportBase[]
  /** Standardised re-exports to merge into the destination file. */
  reExports?: ReExportBase[]
  /** Definition objects to include in the destination file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Free-form content set on the destination file's neutral `custom` slot
   * ({@link FileBase.custom}) — a codegen banner on a code file, or the
   * body of an ad-hoc non-code file. Last write wins; a write of
   * `undefined` or `nothing` changes nothing.
   */
  custom?: Stringable
  /** The destination file path. */
  destinationPath: WorkspacePath
  /**
   * The path to an Index IN that file to insert the definitions into, rather
   * than the file's Index — a class or interface body. Every step must
   * already exist and its value must be an
   * {@link import('@/dsl/Index.ts').Index}; `imports`, `reExports` and
   * `custom` always target the file.
   */
  into?: IndexPath
}

/** Options for inserting a model: {@link InsertOptions} under its historical name. */
export type InsertModelOptions<ProjectionOptions = undefined> = InsertOptions<ProjectionOptions>

/**
 * Arguments for picking a specific export from a generator module.
 *
 * Used to select and configure specific exports from generator modules
 * during the artifact generation process.
 */
export type PickArgs = {
  /** The name of the export to pick from the generator module */
  name: string
  /** The file path where the export should be made available */
  exportPath: WorkspacePath
}

/**
 * Arguments for `GenerateContext.findDefinition`.
 *
 * Deliberately not {@link PickArgs}, which `RenderContext.pick` also takes:
 * `pick` reads file-level definitions only, so sharing one type would let
 * `into` be passed there and silently ignored — returning nothing, or an
 * unrelated file-level declaration that happens to share the name.
 */
export type FindDefinitionArgs = Omit<PickArgs, 'name'> & {
  /** The name of the definition. Give this or `key`. */
  name?: string
  /**
   * The declaration key of the identifier of the definition. An insert
   * gives it: two definitions of one name and two keys are two definitions.
   */
  key?: string
  /**
   * The path to an Index in that file to look inside, rather than the
   * file's Index. A definition in a class and one at the file level may
   * share a name without colliding, so the place is part of the lookup.
   */
  into?: IndexPath
}

/**
 * Arguments for building model content settings.
 *
 * @template V - The value type for the model
 * @template EnrichmentType - Optional enrichment type for the model
 */
export type BuildModelSettingsArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  /** The model's ref; an `OasRef` fits it. */
  ref: RefParts
  projection: ModelProjection<V, EnrichmentType, ProjectionOptions>
  /**
   * Model variant whose enrichment / identifier / export path
   * should be resolved (see {@link Variant}). Threaded from the
   * Driver into the projection's static methods and the
   * {@link ContentSettings} built for this insertion.
   */
  variant?: string
} & ProjectionOptionsArg<NoInfer<ProjectionOptions>>

/**
 * Arguments for generating OAS operation content settings.
 *
 * @template V - The value type for the operation
 * @template EnrichmentType - Optional enrichment type for the operation
 */
export type ToOasOperationSettingsFields<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  operation: OasOperation
  projection: OasOperationProjection<V, EnrichmentType, ProjectionOptions>
  /**
   * Operation variant whose enrichment / identifier / export path
   * should be resolved (see {@link Variant}). Threaded from the
   * Driver into the projection's static methods and the
   * {@link ContentSettings} built for this insertion.
   */
  variant?: string
  /**
   * The file to use instead of the projection's own `toExportPath`.
   *
   * The Driver passes the path of the Index for a projection with no file
   * of its own: the definition is written inside the Index that it is
   * inserted into. It is the Index's `ContentSettings.exportPath`, used as
   * it is: the suffix was applied when that was made.
   */
  exportPath?: WorkspacePath
  /**
   * The identifiers that lead to the Index the definition goes in, for a
   * projection with no file of its own. Becomes `ContentSettings.indexPath`.
   */
  indexPath?: IdentifierPath
}

/** {@link ToOasOperationSettingsFields} plus the caller's options. */
export type ToOasOperationSettingsArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = ToOasOperationSettingsFields<V, EnrichmentType, ProjectionOptions> &
  ProjectionOptionsArg<NoInfer<ProjectionOptions>>

/** Arguments accepted by `GenerateContext.parseEnrichments`. */
export type ParseEnrichmentsArgs<EnrichmentType> = {
  generatorId: string
  /**
   * Where the subject's own values are under `[generatorId]`, the variant
   * included: `[path, method, variant]` for an operation,
   * `[name, method, variant]` for a webhook, `[modelKey, variant]` for a model.
   */
  subjectPath: readonly string[]
  /** The schema of the generator's entry, for `{ subject, generator, stack }`. */
  schema: v.GenericSchema<unknown, EnrichmentType>
}

/** Arguments for `GenerateContext.claimInlineName`. */
export type ClaimInlineNameArgs = {
  /** The name the generator asks for. */
  name: string
  /** The file that declares the definition. */
  destinationPath: WorkspacePath
  /** The language of the definition: its `toNameScope` gives the scope of the name. */
  lang: Lang
  /**
   * The model projection class that renders the inline schema. The run
   * names its component models first, so a component always has its name.
   * Absent: the class of the model that is built now.
   */
  projection?: unknown
}

/** Arguments accepted by `GenerateContext.toOperationContentSettings`. */
export type ToOperationSettingsArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = ToOasOperationSettingsArgs<V, EnrichmentType, ProjectionOptions>

/** Arguments accepted by `GenerateContext.toWebhookContentSettings`. */
export type ToWebhookSettingsArgs<
  V extends GeneratedValue,
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> = {
  webhook: OasWebhook
  projection: WebhookProjection<V, EnrichmentType, ProjectionOptions>
  /**
   * Webhook variant whose enrichment / identifier / export path should be
   * resolved (see {@link Variant}). Threaded from the Driver into the
   * projection's static methods and the {@link ContentSettings} built for
   * this insertion.
   */
  variant?: string
} & ProjectionOptionsArg<NoInfer<ProjectionOptions>>

/**
 * The type of the `context` that `transform`, projections and snippets
 * receive. Use it as the type of a `context` argument in a generator.
 *
 * {@link GenerateContext} implements it. See that class for what a generator
 * does with the context.
 */
export type GenerateContextType = {
  /** The settings of the run: each one that generation reads has a value, also when the host gives none. */
  settings: RunSettings
  /**
   * The run's logger. A line logged inside a transform carries the
   * subject's stack trail, and a `warn` or `error` line sets the
   * subject's result to `'warning'` or `'error'`.
   */
  logger: Logger
  /**
   * The pending models, outermost first: the last is the model whose
   * projection constructor is running, the source of any reference made now.
   * Kept by the `ModelDriver`.
   */
  pendingStack: PendingDefinition[]
  document: SkmtcParsedDocument
  /**
   * Attribution (gen-maps) state. It does not decide whether a
   * `SnippetBase` wraps its `toString`: {@link capturesRender} does.
   */
  attribution?: AttributionState
  /**
   * The active attribution capture sink, or `undefined` outside the
   * capture interval. Read by every `SnippetBase` instance's `toString`
   * wrapper; `RenderContext` opens/closes the interval through the shared
   * {@link import('@/anchors/CaptureSink.ts').CaptureChannel} that
   * `CoreContext` wires into both contexts. In a run with no capturing
   * render (`capturesRender` false, as in a bare test mock) no snippet
   * has a wrapper, so nothing reads it.
   */
  captureSink: CaptureSink | undefined
  /**
   * Whether the run has a capturing render (attribution emission is
   * configured). Read once by every `SnippetBase` instance, at
   * construction: it installs its `toString` wrapper only when this is
   * true.
   */
  capturesRender: boolean
  toArtifacts: (stackTrail: StackTrail) => GenerateResult
  registerJson: ({ destinationPath, json }: RegisterJsonArgs) => void
  registerMarkdown: ({ destinationPath, markdown }: RegisterMarkdownArgs) => void
  register: (args: ContextRegisterArgs) => void
  /** Look up an existing file by path (no creation); the neutral read primitive. Throws for a file given to the host by `onArtifact`. */
  getFile: (filePath: WorkspacePath) => FileBase | undefined
  /** Look up an existing file by its normalized path, which is its key: a miss is not normalized again. Throws for a file given to the host by `onArtifact`. */
  getFileByWorkspacePath: (path: WorkspacePath) => FileBase | undefined
  /** Read-only view of every file generated so far, without those given to the host by `onArtifact` — an inspection/tooling seam (not coordination). */
  inspectedFiles: ReadonlyMap<string, FileBase>
  /** Store a language-constructed file; the neutral write primitive. Returns the stored file. */
  addFile: <File extends FileBase>(file: File) => File
  toOperationContentSettings: <V extends GeneratedValue, EnrichmentType, ProjectionOptions>(
    args: ToOperationSettingsArgs<V, EnrichmentType, ProjectionOptions>
  ) => ContentSettings<EnrichmentType>
  toWebhookContentSettings: <V extends GeneratedValue, EnrichmentType, ProjectionOptions>(
    args: ToWebhookSettingsArgs<V, EnrichmentType, ProjectionOptions>
  ) => ContentSettings<EnrichmentType>
  toModelContentSettings: <V extends GeneratedValue, EnrichmentType, ProjectionOptions>(
    args: BuildModelSettingsArgs<V, EnrichmentType, ProjectionOptions>
  ) => ContentSettings<EnrichmentType>
  resolveSchemaRefOnce: (ref: RefParts) => OasSchema | OasRef<'schema'>
  /**
   * The name in the run of a definition that a generator names itself: an
   * inline schema. Call it before you make the identifier, and use the name
   * it returns. The name has a counter when a model or an operation has the
   * name in the scope, or when the definition that is built now has one
   * (`settings.generate.deduplicate`).
   */
  claimInlineName: (args: ClaimInlineNameArgs) => string
  /**
   * @internal
   * Calls `construct` while the definition of `settings` is built: an inline
   * definition made in the call gets the counter of `settings`, unless its
   * name holds the name of `settings`. The Drivers call it round the
   * constructor of a projection.
   */
  whileBuilding: <Result>(
    settings: { identifier: { name: string }; counter?: number },
    construct: () => Result
  ) => Result
  /**
   * Inserts the definition of a projection of any kind.
   *
   * With `params`: the definition of a projection with params, such as an
   * Index. The first call builds it and puts it into its file. Each later
   * call with the same params gives the same one.
   *
   * With `operation`, `ref` or `webhook`: the definition of that subject.
   */
  insert: Insert
  /** The identifier and the export path of a projection with params. It builds nothing. */
  toParamsContentSettings: <V extends ParamsProjectionInstance<Params> & GeneratedValue, Params = undefined>(
    args: InsertParamsArgs<V, Params>
  ) => ContentSettings
  /** The Definition named `name` in `exportPath` (or inside the declaration `into`), or `undefined`. */
  findDefinition: ({ name, exportPath, into }: FindDefinitionArgs) => DefinitionBase | undefined
  /**
   * The recording enrichment accessor — the single choke point every
   * enrichment lookup routes through. Reads the node at
   * `settings.enrichments[...segments]` (segments are literal keys, never
   * dotted paths) and records the read for the post-walk consumption
   * audit, so configured-but-never-read entries surface as
   * `UNCONSUMED_ENRICHMENT` warnings.
   */
  readEnrichment: (segments: readonly string[]) => unknown
  /**
   * Read the `{ subject, generator, stack }` enrichments of a generator and
   * parse them with `schema`. An entry's `toEnrichments` calls it with the
   * place of its kind of subject. Each read is recorded for the audit
   * ({@link GenerateContextType.readEnrichment}), and each key that the
   * schema drops is reported.
   *
   * @throws when a value does not fit the schema, and names its place in
   *   `skmtc.config.json`.
   */
  parseEnrichments: <EnrichmentType>(args: ParseEnrichmentsArgs<EnrichmentType>) => EnrichmentType
  /**
   * Add an enrichment warning to this run's audit, deduplicated on
   * `(type, path)`. Used by `parseEnrichments` for
   * `UNKNOWN_ENRICHMENT_KEY` reports; the warnings surface on
   * `GenerateResult.enrichmentWarnings` and ride the manifest.
   */
  reportEnrichmentWarning: (warning: EnrichmentWarning) => void
}
