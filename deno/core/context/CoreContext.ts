import { GenerateContext } from '@/context/GenerateContext.ts'
import { toInspection } from '@/run/toInspection.ts'
import { RenderContext } from '@/context/RenderContext.ts'
import { renderFile } from '@/context/renderFile.ts'
import { ParseContext } from '@/context/ParseContext.ts'
import type { OasDocument } from '@/oas/document/Document.ts'
import type { ClientSettings } from '@/types/Settings.ts'
import type { ResultType } from '@/types/Results.ts'
import * as log from '@std/log'
import { LogLevels } from '@std/log/levels'
import type { Logger } from '@/types/Logger.ts'
import { ResultsHandler } from '@/context/ResultsHandler.ts'
import { LogLinesHandler } from '@/context/LogLinesHandler.ts'
import { StderrConsoleHandler } from '@/context/StderrConsoleHandler.ts'
import type { LogLineLevel } from '@/types/LogLine.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { ResultsLog } from '@/helpers/ResultsLog.ts'
import type { FileBase } from '@/dsl/FileBase.ts'
import type { CaptureChannel } from '@/anchors/CaptureSink.ts'
import { join } from '@std/path/join'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { Preview } from '@/types/Preview.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { JsonFile } from '@/dsl/JsonFile.ts'
import type { FilesRenderResult, ToArtifactsResult } from '@/context/generateTypes.ts'
import { bold, gray, red, yellow, blue } from '@std/fmt/colors'
import type { SkmtcParsedDocument, SkmtcDocumentInput } from '@/types/SkmtcDocument.ts'
import type { AttributionState } from '@/types/AttributionState.ts'
import type { SupportedSubjects } from '@/types/SupportedSubjects.ts'
import type { EnrichmentDefaults } from '@/types/EnrichmentDefaults.ts'
import type { ParseIssue } from '@/context/ParseIssue.ts'
import { toSerializedError } from '@/types/SerializedError.ts'
import type { EnrichmentWarning } from '@/enrichments/EnrichmentWarning.ts'
import { GenerationFailure } from '@/context/toGenerationFailure.ts'
import { toCountPhrase } from '@/helpers/toCountPhrase.ts'
import { markPlannedParse } from '@/oas/document/documentSource.ts'

/**
 * Represents the parse phase of the SKMTC pipeline.
 *
 * The parse phase converts OpenAPI v3 JSON documents into internal OAS objects,
 * handling schema validation, reference resolution, and data transformation.
 */
export type ParsePhase = {
  /** Identifies this as the parse phase */
  type: 'parse'
  /** The unified parse context — handles both OAS and GQL via its
   * internal protocol-discriminated state. */
  context: ParseContext
}

/**
 * Represents the generate phase of the SKMTC pipeline.
 *
 * The generate phase transforms parsed OAS objects into generator-specific artifacts,
 * applying templates, handling references, and preparing output files.
 */
export type GeneratePhase = {
  /** Identifies this as the generate phase */
  type: 'generate'
  /** The generate context for artifact creation and processing */
  context: GenerateContext
}

/**
 * Represents the render phase of the SKMTC pipeline.
 *
 * The render phase takes generator artifacts and renders them to formatted files,
 * applying code formatting, file system operations, and final output generation.
 */
export type RenderPhase = {
  /** Identifies this as the render phase */
  type: 'render'
  /** The render context for file output and formatting */
  context: RenderContext
}

/**
 * Union type representing any phase of the SKMTC pipeline execution.
 *
 * Each execution phase contains its type identifier and associated context,
 * allowing for type-safe phase handling and context access throughout the pipeline.
 */
export type ExecutionPhase = ParsePhase | GeneratePhase | RenderPhase

type GenerateArgs = {
  document: SkmtcParsedDocument
  settings: ClientSettings | undefined
  toGeneratorConfigMap: <EnrichmentType = undefined>() => GeneratorsMapContainer<EnrichmentType>
  /** The run's capture channel, or `undefined` for a run that captures no render. */
  captureChannel: CaptureChannel | undefined
}

type CoreContextArgs = {
  spanId: string
  logsPath?: string
  silent: boolean
  /** The lowest level kept in the returned `logs`. Defaults to `'WARN'`. */
  logLevel?: LogLineLevel
}

type RenderArgs = {
  files: Map<string, FileBase>
  previews: Record<string, Preview>
  basePath: string | undefined
  attribution: AttributionState | undefined
  captureChannel: CaptureChannel | undefined
}

/**
 * Arguments for the `toArtifacts` method of CoreContext.
 *
 * Contains all the necessary configuration for transforming a
 * source document into code artifacts through the SKMTC parse +
 * generate + render phases.
 *
 * On the OAS side `document.value` is the *raw* OpenAPI v3 document —
 * `CoreContext.toArtifacts` runs the parse phase itself. On the GQL
 * side `document.value` is a pre-parsed {@link GqlDocument}, since SDL
 * parsing lives in the `parsers/graphql` sub-export to keep the
 * `graphql` npm dependency optional for consumers.
 */
export type ToArtifactsArgs = {
  /** Stack trail for distributed tracing */
  stackTrail: StackTrail
  /**
   * Source document. OAS variant carries the raw OpenAPI v3 JSON; GQL
   * variant carries a pre-parsed {@link GqlDocument}. The generate
   * phase reads the post-parse {@link SkmtcDocument}; both model and
   * operation generators dispatch on `document.type`.
   */
  document: SkmtcDocumentInput
  /** Client settings for customization (optional) */
  settings: ClientSettings | undefined
  /** Function that returns the generator configuration map */
  toGeneratorConfigMap: <EnrichmentType = undefined>() => GeneratorsMapContainer<EnrichmentType>
  /** Whether to suppress console output */
  silent: boolean
  /**
   * Optional attribution (gen-maps) **emission** config. Location
   * capture is always on; when `postPass` is set, the run's snippets wrap
   * their `toString` and the pipeline emits sidecars + a generation map
   * alongside the usual artifacts. See
   * {@link AttributionState}.
   */
  attribution?: AttributionState
  /**
   * When `true`, serialize the live `inspectedFiles` graph into the result's
   * `inspection` field (see {@link toInspection}). Off by default; the pipeline
   * is otherwise untouched.
   */
  inspect?: boolean
  /**
   * Called with each file of the run when the file is complete: its path, as
   * a key of `artifacts`, and its text. The run then keeps no file's text,
   * and `artifacts` of the result is empty; `manifest.files` has every file.
   *
   * For an OpenAPI document the run gives a file as soon as no subject left
   * to run can write to it or read from it, so that a host can write it and
   * the run can let it go. That run goes subject by subject, and writes the
   * same files. A file can have its definitions in another order when more
   * than one generator inserts into it: each subject runs every generator
   * before the next subject runs. A run without `onArtifact` takes the model
   * generators first, then the operation generators, then the webhook
   * generators, so the order of these kinds in the config changes no file.
   * A run with
   * `attribution.postPass` or `inspect`, or of a GraphQL document, gives
   * every file at the end.
   *
   * A run that fails has no files. What it gave before it failed, the host
   * must drop. After the first subject that fails it gives no more.
   */
  onArtifact?: (path: string, content: string) => void
}

type RunPhaseName = 'parse' | 'generate' | 'render'

type ToRunFailedIssueArgs = {
  /** The `CoreContext` method that failed. */
  entry: 'toArtifacts' | 'toSupportedSubjects' | 'toEnrichmentDefaults'
  protocol: SkmtcDocumentInput['type']
  error: unknown
}

type SetupLoggerArgs = {
  spanId: string
  logsPath?: string
  logLines: LogLinesHandler
}

/**
 * The main orchestration class for the SKMTC transformation pipeline.
 *
 * `CoreContext` manages the three-phase process of transforming OpenAPI v3 documents
 * into code artifacts. It coordinates parsing, generation, and rendering phases while
 * providing logging, tracing, and error handling capabilities.
 *
 * ## Pipeline Phases
 *
 * 1. **Parse Phase**: Uses {@link ParseContext} to convert OpenAPI JSON into OAS objects
 * 2. **Generate Phase**: Uses {@link GenerateContext} to transform OAS objects with generators
 * 3. **Render Phase**: Uses {@link RenderContext} to format and prepare final artifacts
 *
 * @example Basic usage
 * ```typescript
 * import { CoreContext } from '@skmtc/core';
 *
 * const context = new CoreContext({
 *   spanId: 'user-api-generation',
 *   logsPath: './logs',
 *   silent: false
 * });
 *
 * const result = await context.toArtifacts({
 *   document: { type: 'oas', value: openApiDoc },
 *   settings: clientSettings,
 *   toGeneratorConfigMap: () => generators,
 *   silent: false,
 *   stackTrail: new StackTrail(['gen'])
 * });
 * ```
 *
 * @example Using individual phases
 * ```typescript
 * const context = new CoreContext({
 *   spanId: 'custom-pipeline',
 *   silent: true
 * });
 *
 * // Parse phase only
 * const { oasDocument } = context.parse(openApiDoc);
 *
 * // Then use document for custom processing
 * console.log('Parsed schemas:', Object.keys(oasDocument.components.schemas));
 * ```
 */
export class CoreContext {
  /** Logger instance for the context */
  logger: Logger

  /** Current execution phase for pipeline tracking */
  #phase: ExecutionPhase | undefined

  /** Results log for tracking generation outcomes */
  #results: ResultsLog

  /** Whether to suppress console output */
  silent: boolean

  /** Keeps this run's log lines for `toArtifacts` to return. */
  #logLines: LogLinesHandler

  /**
   * Whether the run logs its phase lines at INFO: when it is not silent and
   * its `logLevel` keeps INFO lines. At the default `'WARN'` it logs none,
   * so the console of a CLI run does not change.
   */
  #logsPhaseLines: boolean

  /**
   * The phase that is running. Set when a phase starts, before its
   * context is set up, so a failure names the phase it happened in.
   */
  #phaseName: RunPhaseName = 'parse'

  /**
   * The issues of this run's parse context, kept after the generate and
   * render phases replace `#phase`, so a later failure still returns them.
   */
  #parseIssues: ParseIssue[] = []

  /**
   * The enrichment warnings of this run, kept so a failure in generate or
   * render still returns them: a misaddressed enrichment is often the cause.
   */
  #enrichmentWarnings: EnrichmentWarning[] = []

  /**
   * Creates a new CoreContext instance.
   *
   * @param args - Configuration for the context
   * @param args.spanId - Unique identifier for this transformation span
   * @param args.logsPath - Optional directory path for log files
   * @param args.silent - Whether to suppress console output
   *
   * @example
   * ```typescript
   * // Basic context with console logging
   * const context = new CoreContext({
   *   spanId: 'my-generation',
   *   silent: false
   * });
   *
   * // Context with file logging
   * const context = new CoreContext({
   *   spanId: 'batch-job-123',
   *   logsPath: './logs/generation',
   *   silent: true
   * });
   * ```
   */
  constructor({ spanId, logsPath, silent, logLevel = 'WARN' }: CoreContextArgs) {
    this.#results = new ResultsLog()

    this.#logLines = new LogLinesHandler(logLevel, {
      toTrail: () => this.currentSubjectTrail?.toString()
    })

    this.logger = this.#setupLogger({ spanId, logsPath, logLines: this.#logLines })

    this.silent = silent
    this.#logsPhaseLines = !silent && LogLevels[logLevel] <= LogLevels.INFO
  }

  /**
   * Builds this run's own `Logger`. It does not call `log.setup` or
   * `log.getLogger`, which replace or share process-global state, so a
   * host's loggers and other runs' loggers are left alone.
   */
  #setupLogger({ spanId, logsPath, logLines }: SetupLoggerArgs): Logger {
    const fileHandlers = logsPath
      ? [
          new log.FileHandler('DEBUG', {
            filename: join(logsPath, `${spanId}.txt`),
            // JSON format for file logs (easier to parse and analyze)
            formatter: logRecord =>
              skmtcJsonFormatter({ logRecord, stackTrail: this.#toLogTrail() })
          })
        ]
      : []

    fileHandlers.forEach(handler => handler.setup())

    return new log.Logger(spanId, 'DEBUG', {
      handlers: [
        new StderrConsoleHandler('DEBUG', {
          formatter: logRecord => skmtcFormatter({ logRecord, stackTrail: this.#toLogTrail() }),
          useColors: true
        }),
        ...fileHandlers,
        logLines,
        new ResultsHandler('WARN', {
          formatter: ({ levelName }) => levelName,
          context: this
        })
      ]
    })
  }

  /**
   * The trail of the subject being generated, or `undefined` outside one
   * (parse, render, and generate work that is not a subject's variant).
   */
  get currentSubjectTrail(): StackTrail | undefined {
    return this.#phase?.type === 'generate' ? this.#phase.context.currentSubjectTrail : undefined
  }

  /** The trail a log line prints: the subject's, or `'SKIPPED'` outside one. */
  #toLogTrail(): string {
    return this.currentSubjectTrail?.toString() ?? 'SKIPPED'
  }

  /**
   * Parses an OpenAPI v3 document into internal OAS objects.
   *
   * This method executes only the parse phase of the pipeline, converting
   * the raw OpenAPI JSON into structured OAS objects that can be used for
   * generation or custom processing.
   *
   * @param documentObject - The OpenAPI v3 document to parse
   * @returns An object containing the parsed OAS document
   *
   * @example
   * ```typescript
   * import { CoreContext } from '@skmtc/core';
   *
   * const context = new CoreContext({
   *   spanId: 'parse-only',
   *   silent: true
   * });
   *
   * const { oasDocument } = context.parse(openApiDoc);
   *
   * // Access parsed components
   * console.log('Models:', Object.keys(oasDocument.components.schemas));
   * console.log('Paths:', Object.keys(oasDocument.paths));
   *
   * // Use for custom processing
   * const userModel = oasDocument.components.schemas['User'];
   * if (userModel && !userModel.isRef()) {
   *   console.log('User properties:', Object.keys(userModel.properties));
   * }
   * ```
   */
  parse(documentObject: OpenAPIV3.Document, stackTrail: StackTrail): { oasDocument: OasDocument } {
    this.#phase = this.#setupParsePhase({ type: 'oas', value: documentObject })

    const parsed = this.#phase.context.parse(stackTrail)
    if (parsed.type !== 'oas') {
      // Unreachable: input was tagged 'oas' so the parsed branch must match.
      throw new Error('CoreContext.parse: expected OAS parsed document')
    }

    return {
      oasDocument: parsed.value
    }
  }

  /**
   * Executes the complete transformation pipeline to generate code artifacts.
   *
   * This method orchestrates all three phases:
   * 1. **Parse**: Convert OpenAPI document to OAS objects
   * 2. **Generate**: Transform OAS objects using generators
   * 3. **Render**: Format and prepare final artifacts
   *
   * The result includes both the generated code files and comprehensive metadata
   * about the generation process, including file mappings, previews, and results.
   *
   * @param args - Configuration for the artifact generation
   * @param args.document - The source document, discriminated by protocol
   *   (`{ type: 'oas', value: OpenAPIV3.Document }` or
   *   `{ type: 'gql', value: GqlDocument }`)
   * @param args.settings - Client settings for customization
   * @param args.toGeneratorConfigMap - Function returning generator configuration
   * @param args.silent - Whether to suppress console output during generation
   * @param args.stackTrail - Stack trail for distributed tracing
   * @returns Promise resolving to rendered artifacts and metadata
   *
   * @example Complete pipeline
   * ```typescript
   * import { CoreContext, StackTrail, toModelEntry, toOasOperationEntry } from '@skmtc/core';
   *
   * const context = new CoreContext({
   *   spanId: 'api-client-gen',
   *   silent: false
   * });
   *
   * const result = context.toArtifacts({
   *   document: { type: 'oas', value: openApiDoc },
   *   settings: {
   *     basePath: './src/api'
   *   },
   *   toGeneratorConfigMap: () => ({
   *     'typescript-models': toModelEntry({
   *       id: 'typescript-models',
   *       transform: ({ context, ref }) => {}
   *     }),
   *     'api-client': toOasOperationEntry({
   *       id: 'api-client',
   *       transform: ({ context, operation }) => {}
   *     })
   *   }),
   *   silent: false,
   *   stackTrail: new StackTrail(['gen'])
   * });
   *
   * // Access generated artifacts
   * console.log('Generated files:', Object.keys(result.artifacts));
   *
   * // Write to filesystem
   * for (const [path, content] of Object.entries(result.artifacts)) {
   *   await Deno.writeTextFile(path, content);
   * }
   *
   * // Access metadata
   * console.log('Generation results:', result.results);
   * console.log('File mappings:', result.files);
   * ```
   *
   * @throws Will throw an error if any phase of the pipeline fails
   */
  toArtifacts({
    document,
    settings,
    toGeneratorConfigMap,
    stackTrail,
    attribution,
    inspect,
    onArtifact
  }: ToArtifactsArgs): ToArtifactsResult {
    const runStartedAt = performance.now()

    try {
      // Parse phase: one unified ParseContext handles both protocols
      // via its internal protocol-discriminated state. `parse()` returns
      // a SkmtcParsedDocument; we collect issues from `context.issues`.
      // A throw while the parse context is set up counts as parse.
      this.#phaseName = 'parse'
      this.#parseIssues = []
      this.#enrichmentWarnings = []

      // A capturing render and an inspection read every file at the end
      // of the run, so such a run gives no file before then. A run that
      // gives files early can build its operations and schemas again when
      // a generator reads them, so the parse context knows it first.
      const givesFilesEarly = onArtifact !== undefined && !attribution?.postPass && !inspect

      const phase = this.#setupParsePhase(document, settings, givesFilesEarly)
      this.#phase = phase
      this.#parseIssues = phase.context.issues
      const parsedDocument: SkmtcParsedDocument = stackTrail.trace('parse', st =>
        phase.context.parse(st)
      )
      this.#logParseLine(parsedDocument, phase.context.issues, runStartedAt)

      // The shared attribution capture channel: snippets constructed
      // during generate hold the GenerateContext, whose `captureSink`
      // reads this slot; RenderContext flips it around the one capturing
      // render. One object per run wires the two phases together. A run
      // with no `attribution.postPass` has no capturing render, so it has
      // no channel, and its snippets install no `toString` wrapper.
      const captureChannel: CaptureChannel | undefined = attribution?.postPass
        ? { sink: undefined }
        : undefined

      // The files a run with `onArtifact` gave before the render phase, as `files` of the result has them.
      const givenFiles: FilesRenderResult['files'] = {}
      let givenBytes = 0

      const { files, previews, inspection, enrichmentWarnings } = stackTrail.trace(
        'generate',
        st => {
          this.#phaseName = 'generate'
          const generatePhase = this.#setupGeneratePhase({
            toGeneratorConfigMap,
            document: parsedDocument,
            settings,
            captureChannel
          })
          this.#phase = generatePhase

          const generated = generatePhase.context.toArtifacts(
            st,
            givesFilesEarly
              ? {
                  reach: phase.context.toReach(),
                  onFile: (path, file) => {
                    // A file that is complete is rendered now, as the render
                    // phase renders the others, with its result at the same place.
                    this.#phaseName = 'render'

                    const rendered = renderFile({
                      content: file.toString(),
                      destinationPath: path,
                      basePath: settings?.basePath
                    })

                    onArtifact(rendered.path, rendered.content)

                    if (this.#logsPhaseLines) {
                      givenBytes += toByteCount({ [rendered.path]: rendered.content })
                    }

                    givenFiles[rendered.path] = {
                      destinationPath: rendered.destinationPath,
                      lines: rendered.lines,
                      characters: rendered.characters
                    }

                    this.captureCurrentResult('success', stackTrail.clone().append(['render', path]))
                    this.#phaseName = 'generate'
                  }
                }
              : undefined
          )
          this.#enrichmentWarnings = generated.enrichmentWarnings

          // Opt-in snapshot of the live files graph, taken after generate populates
          // it and before render replaces the phase. Off unless `inspect` is set.
          return {
            ...generated,
            inspection: inspect ? toInspection(generatePhase.context.inspectedFiles) : undefined
          }
        }
      )

      // Render is a single capture pass: it renders each File once and,
      // when `attribution.postPass` is configured, simultaneously captures
      // the producer occurrence tree and emits sidecars + the generation
      // map (folded into `RenderContext.render`). No separate pre-render
      // post-pass, no re-render — the old `_rendered` cache that faked
      // "render once" across two passes is gone.
      const renderStartedAt = performance.now()
      const renderOutput = stackTrail.trace('render', st => {
        this.#phaseName = 'render'
        this.#phase = this.#setupRenderPhase({
          files,
          previews,
          basePath: settings?.basePath,
          attribution,
          captureChannel
        })

        return this.#phase.context.render(st)
      })

      if (this.#logsPhaseLines) {
        // The render line counts what the render phase rendered. The run's
        // line counts every file, also those given before that phase.
        const renderedFiles = Object.keys(renderOutput.artifacts).length
        const renderedBytes = toByteCount(renderOutput.artifacts)
        const fileCount = toCountPhrase(renderedFiles + Object.keys(givenFiles).length, 'file')
        const byteCount = toCountPhrase(renderedBytes + givenBytes, 'byte')

        this.logger.info(
          `render: ${toCountPhrase(renderedFiles, 'file')}, ${toCountPhrase(renderedBytes, 'byte')}, ` +
            `${toElapsedMs(renderStartedAt)} ms`
        )
        this.logger.info(
          `toArtifacts: ${toCountPhrase(Object.keys(toGeneratorConfigMap()).length, 'generator')}, ` +
            `${fileCount}, ${byteCount}, ${toIssueCounts(phase.context.issues)}, ` +
            `${toElapsedMs(runStartedAt)} ms`
        )
      }

      if (onArtifact !== undefined) {
        Object.entries(renderOutput.artifacts).forEach(([path, content]) => onArtifact(path, content))
      }

      return {
        ...renderOutput,
        ...(onArtifact !== undefined
          ? { artifacts: {}, files: { ...givenFiles, ...renderOutput.files } }
          : {}),
        results: this.#results.toTree(),
        parseIssues: phase.context.issues,
        enrichmentWarnings,
        inspection,
        logs: [...this.#logLines.lines]
      }
    } catch (error) {
      console.error(error)

      this.logger.error(toSerializedError(error).message, error)

      // Surface the fatal error as a synthesized parse-issue so
      // downstream consumers (CLI `generate`, the manifest writer)
      // can tell a successful 0-file run apart from a crashed run.
      //
      // The parse issues recorded before the throw are kept, in any
      // phase, so incremental diagnostics aren't lost, and the
      // top-level failure is appended on the end.
      const priorIssues = this.#parseIssues
      const fatalIssue = this.#toRunFailedIssue({
        entry: 'toArtifacts',
        protocol: document.type,
        error
      })

      return {
        artifacts: {},
        files: {},
        previews: {},
        results: this.#results.toTree(),
        parseIssues: [...priorIssues, fatalIssue],
        enrichmentWarnings:
          error instanceof GenerationFailure ? error.enrichmentWarnings : this.#enrichmentWarnings,
        logs: [...this.#logLines.lines]
      }
    } finally {
      this.#closeFileHandlers()
    }
  }

  /**
   * Capability-only sibling of {@link toArtifacts}: parse the document, then
   * evaluate each generator's `isSupported` over its subjects — no transform,
   * no render. Returns the subjects each generator supports, plus parse issues.
   */
  toSupportedSubjects({
    document,
    settings,
    toGeneratorConfigMap,
    stackTrail
  }: Pick<ToArtifactsArgs, 'document' | 'settings' | 'toGeneratorConfigMap' | 'stackTrail'>): {
    subjects: SupportedSubjects
    parseIssues: ParseIssue[]
  } {
    const runStartedAt = performance.now()

    try {
      this.#phaseName = 'parse'
      this.#parseIssues = []
      const phase = this.#setupParsePhase(document, settings)
      this.#phase = phase
      this.#parseIssues = phase.context.issues
      const parsedDocument: SkmtcParsedDocument = stackTrail.trace('parse', st =>
        phase.context.parse(st)
      )
      this.#logParseLine(parsedDocument, phase.context.issues, runStartedAt)

      const subjects = stackTrail.trace('generate', () => {
        this.#phaseName = 'generate'
        // Capability probing never renders, so it has no capture channel.
        const generatePhase = this.#setupGeneratePhase({
          toGeneratorConfigMap,
          document: parsedDocument,
          settings,
          captureChannel: undefined
        })
        this.#phase = generatePhase

        return generatePhase.context.toSupportedSubjects()
      })

      this.#logInfo(
        `toSupportedSubjects: ${toCountPhrase(Object.keys(subjects).length, 'generator')}, ` +
          `${toIssueCounts(phase.context.issues)}, ${toElapsedMs(runStartedAt)} ms`
      )

      return { subjects, parseIssues: phase.context.issues }
    } catch (error) {
      this.logger.error(toSerializedError(error).message, error)

      const priorIssues = this.#parseIssues

      return {
        subjects: {},
        parseIssues: [
          ...priorIssues,
          this.#toRunFailedIssue({ entry: 'toSupportedSubjects', protocol: document.type, error })
        ]
      }
    } finally {
      this.#closeFileHandlers()
    }
  }

  /**
   * Seed-values sibling of {@link toSupportedSubjects}: parse the document, then
   * call each generator's `toEnrichmentDefaults` over its supported subjects —
   * no transform, no render. Returns the default enrichment values keyed by the
   * `skmtc.config.json#settings.enrichments` routing, plus parse issues. Fails open
   * like {@link toArtifacts}: a bad schema surfaces as a `parseIssue` and the
   * defaults map is returned empty.
   */
  toEnrichmentDefaults({
    document,
    settings,
    toGeneratorConfigMap,
    stackTrail
  }: Pick<ToArtifactsArgs, 'document' | 'settings' | 'toGeneratorConfigMap' | 'stackTrail'>): {
    enrichmentDefaults: EnrichmentDefaults
    parseIssues: ParseIssue[]
  } {
    const runStartedAt = performance.now()

    try {
      this.#phaseName = 'parse'
      this.#parseIssues = []
      const phase = this.#setupParsePhase(document, settings)
      this.#phase = phase
      this.#parseIssues = phase.context.issues
      const parsedDocument: SkmtcParsedDocument = stackTrail.trace('parse', st =>
        phase.context.parse(st)
      )
      this.#logParseLine(parsedDocument, phase.context.issues, runStartedAt)

      const enrichmentDefaults = stackTrail.trace('generate', () => {
        this.#phaseName = 'generate'
        // Seeding never renders, so it has no capture channel.
        const generatePhase = this.#setupGeneratePhase({
          toGeneratorConfigMap,
          document: parsedDocument,
          settings,
          captureChannel: undefined
        })
        this.#phase = generatePhase

        return generatePhase.context.toEnrichmentDefaults()
      })

      this.#logInfo(
        `toEnrichmentDefaults: ${toCountPhrase(Object.keys(enrichmentDefaults).length, 'generator')} with defaults, ` +
          `${toIssueCounts(phase.context.issues)}, ${toElapsedMs(runStartedAt)} ms`
      )

      return { enrichmentDefaults, parseIssues: phase.context.issues }
    } catch (error) {
      this.logger.error(toSerializedError(error).message, error)

      const priorIssues = this.#parseIssues

      return {
        enrichmentDefaults: {},
        parseIssues: [
          ...priorIssues,
          this.#toRunFailedIssue({ entry: 'toEnrichmentDefaults', protocol: document.type, error })
        ]
      }
    } finally {
      this.#closeFileHandlers()
    }
  }

  /** Logs a phase line at INFO when {@link #logsPhaseLines}. */
  #logInfo(message: string): void {
    if (this.#logsPhaseLines) {
      this.logger.info(message)
    }
  }

  /** The line after parse: the protocol, the operations and models, the issues and the time. */
  #logParseLine(document: SkmtcParsedDocument, issues: ParseIssue[], startedAt: number): void {
    if (!this.#logsPhaseLines) {
      return
    }

    const issueCounts = toIssueCounts(issues)
    const milliseconds = toElapsedMs(startedAt)

    switch (document.type) {
      case 'oas': {
        const { openapi, operations, webhooks, components } = document.value
        const webhookCount =
          webhooks.length > 0 ? `${toCountPhrase(webhooks.length, 'webhook')}, ` : ''
        const modelCount = components?.toSchemasRefNames().length ?? 0

        this.#logInfo(
          `parse: OpenAPI ${openapi}, ${toCountPhrase(operations.length, 'operation')}, ${webhookCount}` +
            `${toCountPhrase(modelCount, 'model')}, ${issueCounts}, ${milliseconds} ms`
        )
        break
      }
      case 'gql': {
        const { operations, registry } = document.value

        this.#logInfo(
          `parse: GraphQL, ${toCountPhrase(operations.length, 'operation')}, ` +
            `${toCountPhrase(registry.toSchemasRefNames().length, 'model')}, ${issueCounts}, ${milliseconds} ms`
        )
        break
      }
      default: {
        const _exhaustive: never = document
        throw new Error(`Unhandled protocol type: ${JSON.stringify(_exhaustive)}`)
      }
    }
  }

  /** Writes and closes the log file, which the constructor opened when `logsPath` was set. */
  #closeFileHandlers(): void {
    this.logger.handlers.forEach(handler => {
      if (handler instanceof log.FileHandler) {
        handler.destroy()
      }
    })
  }

  /**
   * The issue for a run that failed outside the per-item catches. Its
   * `location` names the entry and the phase, for example
   * `toArtifacts:render`.
   */
  #toRunFailedIssue({ entry, protocol, error }: ToRunFailedIssueArgs): ParseIssue {
    const phaseName = this.#phaseName
    const cause = toSerializedError(error)
    const location = new StackTrail([entry, phaseName]).toString()
    const message = `${phaseName} phase failed: ${cause.message}`

    switch (protocol) {
      case 'oas':
        return { protocol, level: 'error', type: 'RUN_FAILED', location, message, cause }
      case 'gql':
        return { protocol, level: 'error', type: 'RUN_FAILED', location, message, cause }
      default: {
        const _exhaustive: never = protocol
        throw new Error(`Unhandled protocol type: ${JSON.stringify(_exhaustive)}`)
      }
    }
  }

  #setupParsePhase(input: SkmtcDocumentInput, settings?: ClientSettings, planned = false): ParsePhase {
    if (settings?.parse && settings.system) {
      this.logger.warn(
        'settings.parse and settings.system are both set: settings.parse is used and settings.system is ignored. ' +
          'settings.system is the deprecated name of settings.parse; remove it.'
      )
    }

    const parseContext = new ParseContext({
      input,
      logger: this.logger,
      silent: this.silent,
      system: settings?.parse ?? settings?.system
    })

    if (planned) {
      markPlannedParse(parseContext)
    }

    return { type: 'parse', context: parseContext }
  }

  #setupGeneratePhase({
    document,
    settings,
    toGeneratorConfigMap,
    captureChannel
  }: GenerateArgs): GeneratePhase {
    const generateContext = new GenerateContext({
      document,
      settings,
      logger: this.logger,
      captureCurrentResult: this.captureCurrentResult.bind(this),
      toGeneratorConfigMap,
      captureChannel,
      logsGeneratorLines: this.#logsPhaseLines
    })

    return { type: 'generate', context: generateContext }
  }

  /**
   * Captures a result at `stackTrail`. Each frame of the trail becomes one
   * level of the `manifest.results` tree.
   *
   * @param result - The type of result to capture (success, warning, error, etc.)
   * @param stackTrail - The trail the result belongs to
   *
   * @example
   * ```typescript
   * stackTrail.trace(['/pets', 'get'], opTrail => {
   *   context.captureCurrentResult('success', opTrail)
   * })
   * // manifest.results: { …, '/pets': { get: 'success' } }
   * ```
   */
  captureCurrentResult(result: ResultType, stackTrail: StackTrail): void {
    this.#results.capture(stackTrail, result)
  }

  #setupRenderPhase({
    files,
    previews,
    basePath,
    attribution,
    captureChannel
  }: RenderArgs): RenderPhase {
    const renderContext = new RenderContext({
      files,
      previews,
      basePath,
      logger: this.logger,
      captureCurrentResult: this.captureCurrentResult.bind(this),
      attribution,
      captureChannel
    })

    return { type: 'render', context: renderContext }
  }
}

/** Milliseconds since `startedAt`, a `performance.now()` reading, rounded. */
const toElapsedMs = (startedAt: number): number => Math.round(performance.now() - startedAt)

/** The size of the artifacts in UTF-8 bytes. */
const toByteCount = (artifacts: Record<string, string>): number => {
  const encoder = new TextEncoder()

  return Object.values(artifacts).reduce(
    (total, content) => total + encoder.encode(content).length,
    0
  )
}

/** The issues by level: `0 errors, 1 warning, 2 debug`. */
const toIssueCounts = (issues: ParseIssue[]): string => {
  const errors = issues.filter(issue => issue.level === 'error').length
  const warnings = issues.filter(issue => issue.level === 'warning').length
  const debug = issues.filter(issue => issue.level === 'debug').length

  return [
    toCountPhrase(errors, 'error'),
    toCountPhrase(warnings, 'warning'),
    toCountPhrase(debug, 'debug', 'debug')
  ].join(', ')
}

/**
 * Arguments for the SKMTC log formatter.
 *
 * Contains the log record and stack trail information needed to format
 * human-readable log entries for the SKMTC processing pipeline.
 */
export type JsonFormatterArgs = {
  /** The Deno log record containing log level, message, and metadata */
  logRecord: {
    /** The log level name */
    levelName: string
    /** The timestamp when the log was created */
    datetime: Date
    /** The log message */
    msg: string
    /** Additional log arguments */
    args: unknown[]
  }
  /** String representation of the current stack trail position */
  stackTrail: string
}

/**
 * Custom pretty-print formatter for SKMTC log entries.
 *
 * Formats log records into human-readable, color-coded output with properly
 * formatted stack traces, making it easier to trace execution and debug issues
 * in the SKMTC pipeline.
 *
 * @param args - Formatter arguments containing log record and stack trail
 * @returns Formatted string for the log entry
 *
 * @example Usage in logger setup
 * ```typescript
 * const handler = new ConsoleHandler("DEBUG", {
 *   formatter: (logRecord) => skmtcFormatter({
 *     logRecord,
 *     stackTrail: context.stackTrail.toString()
 *   })
 * });
 * ```
 *
 * @example Output format
 * ```
 * [ERROR] 2024-01-16 10:32:59.772
 * Error: Invariant failed: Expected object schema
 *     at invariant (file:///.../bundle.js:4445:9)
 *     at new Table (file:///.../bundle.js:17632:5)
 * ```
 */
export function skmtcFormatter({ logRecord, stackTrail }: JsonFormatterArgs): string {
  const { levelName, datetime, msg } = logRecord

  // Format timestamp as readable date/time
  const timestamp = datetime.toISOString().replace('T', ' ').replace('Z', '')

  // Choose color based on log level
  let levelColor: (str: string) => string
  switch (levelName) {
    case 'ERROR':
      levelColor = red
      break
    case 'WARN':
      levelColor = yellow
      break
    case 'INFO':
      levelColor = blue
      break
    case 'DEBUG':
      levelColor = gray
      break
    default:
      levelColor = (str: string) => str
  }

  // Format the header with colored level
  const header = `${levelColor(bold(`[${levelName}]`))} ${gray(timestamp)}`

  // Add stack trail if it's not "SKIPPED"
  const stackTrailLine = stackTrail !== 'SKIPPED' ? `\n${gray('Stack:')} ${stackTrail}` : ''

  // Format the message (preserve multi-line errors and stack traces)
  const formattedMessage = toMessageWithStack(logRecord)

  return `${header}${stackTrailLine}\n${formattedMessage}\n`
}

/**
 * JSON formatter for SKMTC file logs.
 *
 * Formats log records into structured JSON for file-based logging,
 * making it easier to parse and analyze logs programmatically.
 *
 * @param args - Formatter arguments containing log record and stack trail
 * @returns Formatted JSON string for the log entry
 *
 * @example Output format
 * ```json
 * {
 *   "stackTrail": "components.schemas.User.properties.email",
 *   "level": "INFO",
 *   "datetime": 1645123456789,
 *   "message": "Processing email property",
 *   "args": { "format": "email", "required": true }
 * }
 * ```
 */
export function skmtcJsonFormatter({ logRecord, stackTrail }: JsonFormatterArgs): string {
  return JSON.stringify({
    stackTrail,
    level: logRecord.levelName,
    datetime: logRecord.datetime.getTime(),
    message: logRecord.msg,
    args: flattenArgs(logRecord.args)
  })
}

function flattenArgs(args: unknown[]): unknown {
  const serializable = args.map(arg => (arg instanceof Error ? toSerializedError(arg) : arg))

  if (serializable.length === 1) {
    return serializable[0]
  } else if (serializable.length > 1) {
    return serializable
  }
}

/**
 * `msg`, followed by the stack of the first `Error` in `args`. A line
 * logged as `logger.error(error.message, error)` prints the stack alone,
 * which starts with the message.
 */
function toMessageWithStack({ msg, args }: JsonFormatterArgs['logRecord']): string {
  const error = args.find(arg => arg instanceof Error)

  if (error?.stack === undefined) {
    return msg
  }

  return error.message === msg ? error.stack : `${msg}\n${error.stack}`
}
