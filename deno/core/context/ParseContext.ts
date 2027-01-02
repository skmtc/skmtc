/**
 * Parse context for an OpenAPI document.
 *
 * Issue collection, logger mirroring and dependency-ref tracking live at
 * the top of the class. The document state sits on `this.protocol`. The
 * logging surface (`logIssue`/`logIssueNoKey`/`logSkippedFields`) accepts
 * a {@link StackTrail} for location; `log` accepts a pre-computed
 * `location` string. All of them funnel into {@link ParseContext.logIssueAt}.
 */

import { toMarkedSchemaOrigins } from '@/extract/extractedMarker.ts'
import type { ExtractedOrigin } from '@/helpers/refFns.ts'
import { recordExtractedSchemas } from '@/oas/document/extractedSchemas.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toDocumentFieldsV3 } from '@/parse/v3-0/document/toDocumentFieldsV3.ts'
import { toDocumentFieldsV3 as toDocumentFieldsV31 } from '@/parse/v3-1/document/toDocumentFieldsV3.ts'
import { toDocumentFieldsV3 as toDocumentFieldsV32 } from '@/parse/v3-2/document/toDocumentFieldsV3.ts'
import { toOasDialect } from '@/parse/toOasDialect.ts'
import type { SystemSettings } from '@/types/Settings.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import type { Logger } from '@/types/Logger.ts'
export type { AttributionState } from '@/types/AttributionState.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { toKeptRefs, type KeptRefs } from '@/parse/keptRefs.ts'
import { toDocumentRefs, type RawRef } from '@/parse/toCyclicRefs.ts'
import { toTakingDocument } from '@/parse/toTakingDocument.ts'
import { toApplyingBrokenParameter, toNameAndIn } from '@/parse/pathParameters.ts'
import type { SkmtcDocumentInput, SkmtcParsedDocument } from '@/types/SkmtcDocument.ts'
import type {
  LogAtArgs,
  LogIssueArgs,
  LogIssueAtArgs,
  LogIssueNoKeyArgs,
  LogSkippedValuesArgs
} from '@/context/parseTypes.ts'
import type { ParseIssue } from '@/context/ParseIssue.ts'
import { toSerializedError } from '@/types/SerializedError.ts'
import { LogLineIssueArg } from '@/types/LogLine.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import type { OasRefData } from '@/oas/ref/ref-types.ts'
import type { OasIssueType } from '@/context/generateTypes.ts'
import { tryParseAt } from '@/context/tryParseAt.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import {
  fromModelKey,
  toRawRefTarget,
  toRefParts,
  toRefPathBucket,
  toRefPathSegments,
  toRefPointer,
  toWrittenSchemaRef,
  type RefParts
} from '@/helpers/refFns.ts'
import { Reach } from '@/parse/Reach.ts'
import { SchemaPositions } from '@/parse/SchemaPositions.ts'
import { type KeptReason, type SchemaForm, splitSchemaForms } from '@/extract/splitSchemaForms.ts'
import { toMarkedSchemaForms } from '@/extract/formMarker.ts'
import { recordSchemaForms } from '@/oas/document/schemaForms.ts'
import { toFreeKey } from '@/helpers/toFreeKey.ts'
import { toRefKey } from '@/parse/toRefKey.ts'
import type { ExtractedSchema } from '@/extract/extractInlineSchemas.ts'
import { fromJsonPointer, toJsonPointer, toPointersAbove } from '@/types/JsonPointer.ts'
import { isAnyMediaType } from '@/oas/mediaType/jsonMediaType.ts'
import { markScalarRef } from '@/oas/mediaType/scalarRefs.ts'
import {
  type InlineSchemaKeyCache,
  type RootKey,
  toInlineSchemaKey,
  toInlineSchemaKeyCache
} from '@/extract/toInlineSchemaKey.ts'
import { toRefTargetV3 } from '@/parse/v3-0/ref/toRefTargetV3.ts'
import { toRefTargetV3 as toRefTargetV31 } from '@/parse/v3-1/ref/toRefTargetV3.ts'
import { toRefTargetV3 as toRefTargetV32 } from '@/parse/v3-2/ref/toRefTargetV3.ts'
import type { ToRefTargetArgs } from '@/parse/v3-1/ref/toRefTargetV3.ts'
import type { ComponentsEntry } from '@/oas/components/Components.ts'
import { toPathOperationsV3 } from '@/parse/v3-0/operation/toOperationsV3.ts'
import { toPathOperationsV3 as toPathOperationsV31 } from '@/parse/v3-1/operation/toOperationsV3.ts'
import { toPathOperationsV3 as toPathOperationsV32 } from '@/parse/v3-2/operation/toOperationsV3.ts'
import { toSchemaV3 } from '@/parse/v3-0/schema/toSchemasV3.ts'
import { toSchemaV3 as toSchemaV31 } from '@/parse/v3-1/schema/toSchemasV3.ts'
import { toSchemaV3 as toSchemaV32 } from '@/parse/v3-2/schema/toSchemasV3.ts'
import type { OasDialect } from '@/parse/toOasDialect.ts'
import { isPlannedParse, setDocumentSource, type OperationPlace } from '@/oas/document/documentSource.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasPathItem } from '@/oas/pathItem/PathItem.ts'
import type { OasFlatSchema, OasSchema } from '@/oas/schema/Schema.ts'
import { Maybe, Nothing, nothing, Present } from '@/dsl/Nothing.ts'
import { emptyArray } from '@/helpers/empty.ts'
import { isDeepEqual } from '@/helpers/isDeepEqual.ts'
import type { RefName } from '@/types/RefName.ts'

// Re-exports kept here for backwards-compat with the previous flat
// surface. New parser helpers should `import type` from
// `./parseTypes.ts` (input/arg shapes) or `./ParseIssue.ts`
// (issue / protocol enums); the class itself stays here.
export type { ParseIssue } from '@/context/ParseIssue.ts'
export type {
  LogAtArgs,
  LogIssueArgs,
  LogIssueAtArgs,
  LogIssueNoKeyArgs,
  LogSkippedValuesArgs,
  ParseContextType,
  ParseErrorInput,
  ParseIssueInput,
  ParseWarningInput
} from '@/context/parseTypes.ts'

type ProtocolState = {
  type: 'oas'
  documentObject: OpenAPIV3.Document
  oasDocument: OasDocument
}

/** An error registered against a ref key, and the location it was logged at. */
type RefError = {
  error: unknown
  location: string | undefined
}

type LogDependencyIssueArgs = {
  /** Full trail of the removed consumer. */
  location: string
  /** The removed ref the consumer depends on. */
  refKey: string
  /** The error that started the removal. */
  rootCause: RefError
}

/** A place that refers to a ref key. */
type RefConsumer = {
  consumer: StackTrail
  /** The key of the ref target whose parse registered it; `undefined` for the document's own walk. */
  refTarget: string | undefined
}

/** What `#checkRefs` reads of an OAS ref. */
type CheckedRef = RefParts & {
  $ref: string
  refType: OasRefData['refType']
  resolveOnce(): unknown
  toLoop(): CheckedRef[] | undefined
}

/** An OAS ref and the place it is written, which `#checkRefs` resolves. */
type WrittenRef = RefConsumer & { ref: CheckedRef }

/** A place an OAS ref is written, with the order the parse read it in. */
type RefPlace = RefConsumer & { order: number }

/** One OAS ref for every place that writes the same `$ref` as the same kind, and those places in parse order. */
type RefGroup = { ref: CheckedRef; places: RefPlace[] }

/** A place where a ref does not resolve, with the ref written there and why. */
type FailingPlace = { ref: CheckedRef; place: RefPlace; error: unknown }

/** The dialect's parser for the target of a ref that does not point at a component. */
type ToRefTarget = (args: ToRefTargetArgs) => ComponentsEntry | undefined

type RemoveHolderArgs = WrittenRef & {
  error: unknown
  type: 'DANGLING_REF' | 'REF_TYPE_MISMATCH'
  message: string
}

type ToDanglingAllOfMemberArgs = {
  /** Why the member names nothing: no schema has its name, or its `$ref`s loop. */
  error: DanglingRefError
  /** The schema that holds the `allOf`. */
  stackTrail: StackTrail
}

/** A schema position as the document has it. */
type RawSchema = OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject

type ExtractSchemaArgs = {
  /** The schema that the parser made from `schema`. */
  value: OasSchema | OasRef<'schema'>
  /** The schema at the position, as the document has it. */
  schema: RawSchema
  /** The trail of the position. */
  stackTrail: StackTrail
}

type ToStringFormatArgs = {
  /** The `format` of the string schema, as the document has it. */
  format: string | undefined
  /** The string schema, for the log. */
  parent: unknown
  /** The trail of the string schema. */
  stackTrail: StackTrail
}

type ToExtractedRefArgs = Omit<ExtractSchemaArgs, 'value'> & { value: OasSchema; origin: ExtractedOrigin }

/** A position that a component schema is made for. */
type ToKeyAtArgs = {
  /** The frames of the position, without those of the run. */
  segments: readonly string[]
  pointer: string
}

type ToExtractedKeyAtArgs = ToKeyAtArgs & Pick<Extracted, 'value' | 'schema' | 'origin'>

type ReadRecursiveArgs = Omit<ExtractSchemaArgs, 'value'> & {
  /** Parses the schema. */
  read: () => OasSchema | OasRef<'schema'>
}

/** A schema that {@link ParseContext.readRecursive} parses. */
type OpenSchema = {
  schema: RawSchema
  /** The frames of its position, without those of the run. */
  segments: readonly string[]
  pointer: string
  /** The `$ref` to it, once the parser has found it inside itself. */
  $ref: Maybe<string>
}

/** An `enum` with one value is a constant, and not a name. */
const isEnum = (enums: Maybe<readonly unknown[]>): boolean =>
  enums.valueOr(emptyArray).filter(value => value !== null).length > 1

/** A schema that {@link ParseContext.extractSchema} made a component. */
/** An extracted schema that `extractInlineSchemas` moves, with the origin that the step writes on it. */
export type MovableSchema = ExtractedSchema & { origin: ExtractedOrigin }

type Extracted = ExtractedSchema & {
  /** Why the parser made it a component. */
  origin: ExtractedOrigin
  /** The schema as the document has it, to build it again in a run that gives files early. */
  schema: RawSchema
  value: OasSchema
}

/** A string, a number, a boolean or a schema with no type: under `*\/*` a body of one is not read as JSON. */
const isScalar = (value: OasSchema): boolean =>
  ['string', 'integer', 'number', 'boolean', 'unknown'].includes(value.type)

/** True when `pointer` is the `schema` of a `*\/*` media type. */
const isAnyMediaTypeSchema = (pointer: string): boolean => {
  const [held, mediaType, content] = (fromJsonPointer(pointer) ?? []).toReversed()

  return held === 'schema' && content === 'content' && mediaType !== undefined && isAnyMediaType(mediaType)
}

/** A `$ref` to a place below a component or below a path: `#/components/schemas/Pet` has one `/` fewer. */
const DEEP_REF = /^#(\/[^/]*){4}/

/**
 * The pointer of each place below a component or a path that one of `refs`
 * points at, as `toRefPointer` spells it. An inline schema can be at such a
 * place.
 */
const toRefPointers = (refs: readonly RawRef[]): Set<string> =>
  new Set(refs.filter(({ $ref }) => DEEP_REF.test($ref)).map(({ $ref }) => toRefPointer(toRefParts({ $ref }))))

/** The first three frames of a place: its component, operation or webhook. */
const toHolderPointer = (segments: readonly string[]): string => toJsonPointer(segments.slice(0, 3))

/**
 * True when the schema at `segments` is what the parser reads in place of the
 * one at `around`: that schema normalized, or with its `allOf`, `oneOf` or
 * `anyOf` merged. A member of one has its index in its trail.
 */
const isStepOf = (segments: readonly string[], around: readonly string[]): boolean =>
  around.every((segment, index) => segments[index] === segment) &&
  segments.slice(around.length).every(segment => ['allOf', 'oneOf', 'anyOf'].includes(segment))

/** A pointer as a `$ref` writes it. A `$ref` is a URI fragment, so a reader decodes a `%` in it. */
const toWrittenPointer = (pointer: string): string => pointer.replaceAll('%', '%25')

/** What `#removeConsumer` removed: the location of each item, and the ref key of each schema that was extracted from one. */
type Removed = { locations: string[]; extracted: string[] }

const nothingRemoved: Removed = { locations: [], extracted: [] }

/** A path-level parameter that `#removePathParameterConsumer` took out of a path item: its `$ref`, or its name and `in`. */
type RemovedPathParameter = ReturnType<typeof toNameAndIn> & {
  entryRef: string | undefined
}

/** Takes a removed path-level parameter out of `pathItem`, which its operations share. */
const removePathParameter = (
  pathItem: Maybe<OasPathItem>,
  { entryRef, name, in: location }: RemovedPathParameter
): void => {
  if (!Nothing.is(pathItem)) {
    pathItem.inner.parameters = pathItem.inner.parameters.filter(parameter =>
      parameter.isRef()
        ? parameter.$ref !== entryRef
        : entryRef !== undefined || parameter.name !== name || parameter.location !== location
    )
  }
}

/** The issue logged when a ref target's parser throws. */
const toInvalidType = (refType: OasRefData['refType']): OasIssueType => {
  switch (refType) {
    case 'schema':
      return 'INVALID_SCHEMA'
    case 'requestBody':
      return 'INVALID_REQUEST_BODY'
    case 'parameter':
      return 'INVALID_PARAMETER'
    case 'response':
    case 'link':
      // A link has no type of its own: in the document's walk its response reports it.
      return 'INVALID_RESPONSE'
    case 'example':
      return 'INVALID_EXAMPLE'
    case 'header':
      return 'INVALID_HEADER'
    case 'securityScheme':
      return 'INVALID_SECURITY_SCHEME'
    default: {
      const _exhaustive: never = refType
      throw new Error(`Unhandled ref type: ${_exhaustive}`)
    }
  }
}

/**
 * The key of a ref's group: places that write the same `$ref` as the same
 * kind resolve it the same way, so they keep one ref (`#refGroups`).
 */
const toRefGroupKey = ({ refType, $ref }: CheckedRef): string => `${refType}\n${$ref}`

const SCHEMA_REF_PREFIX = '#/components/schemas/'

/** The frames of a location that is in a component schema. */
const SCHEMA_FRAMES = 'components:schemas:'

/** A `$ref` to a component schema inside a message, up to the end of its key. */
/** Why a schema has no forms, as the message of `SCHEMA_KEPT_AS_WRITTEN` says it. */
const KEPT_BECAUSE: Record<KeptReason, string> = {
  'no-side': 'a place that is no request and no response of an operation refers to it, or to a schema that refers to it: a webhook, a callback, or a component that no operation uses',
  'ref-below': 'a "$ref" points to a place below it, or below a schema that refers to it',
  discriminator: 'a discriminator names one of those properties, in it or in a schema that refers to it'
}

/** Finds `ref` in a message, where it is the whole `$ref` or the start of one to a place below the component. */
const toFormRefPattern = (ref: string): RegExp => new RegExp(`${ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=["'\`\\s/,)}\\]\\\\]|$)`, 'g')

/** A location as the author wrote it, and the key of the component that the parser read it in, when that is a form or a component with forms. */
type WrittenPlace = { location: string; formKey: string | undefined }

/** Two issues with the same level, type, location and message are the same issue. */
const toIssueIdentity = (issue: ParseIssue): string =>
  [issue.level, issue.type, issue.location, issue.message].join('\u0000')

/** The stored form of an issue: an error's `cause` as a `SerializedError`. */
const toParseIssue = (issue: LogIssueAtArgs): ParseIssue => {
  if (issue.level !== 'error') {
    return issue
  }

  const { protocol, location, message } = issue
  const cause = issue.cause === undefined ? {} : { cause: toSerializedError(issue.cause) }

  return { protocol, level: 'error', type: issue.type, location, message, ...cause }
}

type ConstructorArgs = {
  input: SkmtcDocumentInput
  logger: Logger
  silent?: boolean
  /** `skmtc.config.json#settings.parse`: how the OpenAPI parsers treat what they cannot read faithfully. */
  system?: SystemSettings
}

/**
 * The context of the parse phase, the first of the three phases. It turns an
 * OpenAPI 3.0, 3.1 or 3.2 document into the objects that generators read.
 *
 * The engine makes it for each run. A generator needs one only in its tests,
 * for {@link parse} or {@link toSchemaV3}.
 *
 * Problems that the parser finds in the document are in `issues`.
 * {@link parse} throws when the input is not an OpenAPI document of one of
 * these versions.
 */
export class ParseContext {
  issues: ParseIssue[] = []
  logger: Logger
  silent: boolean
  protocol: ProtocolState
  /**
   * The StackTrail of the currently-traversed position. Set by
   * factories via {@link ParseContext.withStackTrail} just before
   * constructing the node so the `OasBase` base can snapshot it.
   * `undefined` outside an active `withStackTrail` scope.
   */
  currentStackTrail: StackTrail | undefined

  /**
   * How the OpenAPI parsers treat what they cannot read faithfully
   * (`skmtc.config.json#settings.parse`). Each setting left out is `strict`.
   */
  system: SystemSettings

  // Dependency-ref tracking. Populated by parsers as they encounter
  // references, keyed by `$ref` strings.
  #refConsumers: Map<string, RefConsumer[]> = new Map()
  #refErrors: Map<string, RefError[]> = new Map()
  /**
   * By `refType` and `$ref` (`toRefGroupKey`): one OAS ref and each place
   * that writes it, which `#checkRefs` resolves once the document is parsed.
   */
  #refGroups: Map<string, RefGroup> = new Map()
  /** How many OAS refs the parse has registered: the order of the next one. */
  #refCount = 0
  /**
   * By each registered OAS ref: the order of its place. A loop of `$ref`s is
   * found by its refs (`#toFailingPlaces`). Weak, so a ref that no group
   * keeps goes once the document lets go of it.
   */
  #refOrders: WeakMap<CheckedRef, number> = new WeakMap()
  /** The key (`toRefKey`) of each ref target `#parseRefTargets` parsed. */
  #refTargets: Set<string> = new Set()
  /** The key of the ref target `#inRefTarget` runs for; `undefined` in the document's own walk. */
  #refTarget: string | undefined
  /** {@link keptRefs}, once a merge, or under `cycles` the first read of an entry, has asked for it. */
  #keptRefs: { value: KeptRefs | undefined } | undefined
  /** The document as the host gave it. */
  #input: OpenAPIV3.Document
  /** What identifies each issue logged so far (`toIssueIdentity`). */
  #issueIdentities: Set<string> = new Set()
  /** How many issues each form gave at each place, by the level, the type and the location, and then by the key of the form. */
  #formIssueCounts: Map<string, Map<string, number>> = new Map()
  /**
   * Frames of the trail `parse()` was called with (`[traceId, spanId,
   * 'parse']` through `toArtifacts`). Every trail built during the walk
   * starts with them; `#toDocumentTrail` strips them.
   */
  #rootFrames: readonly string[] = []
  /** The dialect `parse()` picked for an OpenAPI document. */
  #dialect: OasDialect | undefined
  /** While a part of the document is built again, nothing is recorded: no issue, no ref and no ref error. */
  #rebuilding = false
  /** Each schema that {@link extractSchema} made a component, by the pointer of its position, in the order of the parse. */
  #extracted: Map<string, Extracted> = new Map()
  /** The same schemas, by key. */
  #extractedByKey: Map<string, Extracted> = new Map()
  /** The same schemas, by the pointer of the component, operation or webhook that each is in ({@link toHolderPointer}). */
  #extractedByHolder: Map<string, Extracted[]> = new Map()
  /** The pointer of each extracted schema that was removed with what it was in. */
  #removedExtracted: Set<string> = new Set()
  /** The schemas that {@link readRecursive} is inside, outermost first. */
  #openSchemas: OpenSchema[] = []
  /** Each schema that {@link readRecursive} found inside itself, by the pointer of what it is in ({@link toHolderPointer}). */
  #recursiveSchemas: Map<string, OpenSchema[]> = new Map()
  /** The key of each recursive schema that a ref names before the schema is parsed, by its pointer. */
  #promisedKeys: Map<string, string> = new Map()
  /** The pointer of the extracted schema that `#rebuildSchema` builds. */
  #rebuiltPointer: string | undefined
  /** The key of each body, response and parameter that has an extracted schema, by its pointer. */
  #rootKeys: Map<string, string> = new Map()
  /** What `toInlineSchemaKey` read from the document, for its next call. The parser does not change the document. */
  #keyCache: InlineSchemaKeyCache = toInlineSchemaKeyCache()
  /** The pointer of each body, response and parameter in {@link #rootKeys}, by its key. */
  #rootPointers: Map<string, string> = new Map()
  /** {@link toRefPointers} of the document, once `#toExtractedRef` has asked for it. */
  #refPointers: Set<string> | undefined
  /** Each `$ref` object of the document, once {@link keptRefs} or `#toExtractedRef` has asked for them. One walk gives both. */
  #documentRefs: readonly RawRef[] | undefined
  /** Each component schema that is the form of a component for one side, by its key ({@link splitSchemaForms}). */
  #forms: Record<string, SchemaForm> = {}
  #hasForms = false
  /** The key of each component that has a form. */
  #formSources: Set<string> = new Set()
  /** {@link schemaPositions}, once a string with `format: binary` has asked for it. */
  #schemaPositions: SchemaPositions | undefined
  /** By path: the path-level parameters `#removePathParameterConsumer` took out of the path item. */
  #removedPathParameters: Map<string, RemovedPathParameter[]> = new Map()

  constructor({ input, logger, silent = true, system }: ConstructorArgs) {
    this.logger = logger
    this.silent = silent
    this.system = system ?? {}

    // A caller without types can leave out the input: `parse()` reports it.
    const value = input?.value

    this.#input = value
    this.protocol = { type: 'oas', documentObject: this.#toReadDocument(value), oasDocument: new OasDocument() }
  }

  /** `value` as the parse reads it: under `parse.intersections: 'cycles'`, each entry that it gives marks its kept refs. */
  #toReadDocument(value: OpenAPIV3.Document): OpenAPIV3.Document {
    const marksEntries = isPlainObject(value) && (this.system.intersections ?? 'cycles') === 'cycles'

    return marksEntries ? toTakingDocument(value, (pointer, entry) => this.keptRefs?.take(pointer, entry)) : value
  }

  /**
   * Writes the request form and the response form of each component schema
   * into the document ({@link splitSchemaForms}), before anything reads it.
   * The result is the input of the parse from here on: the keys, the ref
   * checks, the positions and a part that is built again all read it. So
   * each of them reads a form as the ordinary component that it is.
   */
  #splitSchemaForms(): void {
    const { document, forms, kept, refs } = splitSchemaForms(this.#input)

    kept.forEach(({ pointer, reason }) =>
      this.logIssueNoKey({
        level: 'warning',
        type: 'SCHEMA_KEPT_AS_WRITTEN',
        message: `This schema has "readOnly" or "writeOnly" properties, and ${KEPT_BECAUSE[reason]}. So it has no request form and no response form: it is one model, with each property as the document has it.`,
        parent: undefined,
        stackTrail: new StackTrail([...this.#rootFrames, ...(fromJsonPointer(pointer) ?? [])])
      })
    )

    // A document that `extractInlineSchemas` wrote has the forms as components, with the marker.
    this.#forms = { ...toMarkedSchemaForms(document), ...forms }
    this.#hasForms = Object.keys(this.#forms).length > 0
    this.#formSources = new Set(Object.values(this.#forms).map(({ source }) => source))

    if (document !== this.#input) {
      this.#input = document
      this.#documentRefs = refs
      this.#refPointers = undefined
      this.#keptRefs = undefined
      this.#schemaPositions = undefined
      this.protocol.documentObject = this.#toReadDocument(document)
    }
  }

  /**
   * `location` with the key of a form replaced by the key of the component
   * that the author wrote: an issue in `RecordRequest` is at `Record`.
   */
  #toWrittenLocation(location: string): string {
    return this.#toWrittenPlace(location).location
  }

  /** `location` as the author wrote it ({@link #toWrittenLocation}), and the key of the form that it is in. */
  #toWrittenPlace(location: string): WrittenPlace {
    // Most issues are not in a component schema: their location is not read.
    if (!this.#hasForms || !location.includes(SCHEMA_FRAMES)) {
      return { location, formKey: undefined }
    }

    const frames = StackTrail.fromString(location).stackTrail
    const start = this.#toDocumentStart(frames)
    const formKey = frames[start] === 'components' && frames[start + 1] === 'schemas' ? frames[start + 2] : undefined
    const form = this.#toForm(formKey)

    // A component that stays as written beside its forms has the faults of its forms too.
    if (form === undefined) {
      return { location, formKey: formKey !== undefined && this.#formSources.has(formKey) ? formKey : undefined }
    }

    return { location: new StackTrail([...frames.slice(0, start + 2), form.source, ...frames.slice(start + 3)]).toString(), formKey }
  }

  /**
   * A message with each `$ref` to a form replaced by the `$ref` that the
   * author wrote: a message can print a schema, and a schema in a form
   * refers to other forms.
   */
  #toWrittenMessage(message: string): string {
    if (!this.#hasForms || !message.includes(SCHEMA_REF_PREFIX)) {
      return message
    }

    // The longest keys first: `RecordRequest2` is not read as `RecordRequest`.
    const formKeys = Object.keys(this.#forms).toSorted((first, second) => second.length - first.length)
    // A message has a `$ref` as the document has it, or inside JSON, where a quote has a backslash.
    const spellings: ((ref: string) => string)[] = [ref => ref, ref => JSON.stringify(ref).slice(1, -1)]

    return formKeys.reduce((text, formKey) => {
      const source = this.#forms[formKey]?.source

      return source === undefined
        ? text
        : spellings.reduce((written, spell) => {
            const form = spell(toWrittenSchemaRef(formKey))

            return written.includes(form) ? written.split(toFormRefPattern(form)).join(spell(toWrittenSchemaRef(source))) : written
          }, text)
    }, message)
  }

  /** The form that the component schema `key` is, or `undefined`. */
  #toForm(key: string | undefined): SchemaForm | undefined {
    return key !== undefined && Object.hasOwn(this.#forms, key) ? this.#forms[key] : undefined
  }

  /** A ref key with the key of a form replaced by the key of the component that the author wrote. */
  #toWrittenRefKey(refKey: string): string {
    const form = refKey.startsWith(SCHEMA_REF_PREFIX) ? this.#toForm(refKey.slice(SCHEMA_REF_PREFIX.length)) : undefined

    return form === undefined ? refKey : `${SCHEMA_REF_PREFIX}${form.source}`
  }

  /** The document the parse fills. */
  get oasDocument(): OasDocument {
    return this.protocol.oasDocument
  }

  /** The input document, as the parse reads it: under `parse.intersections: 'cycles'`, each entry it gives marks its kept refs. */
  get documentObject(): OpenAPIV3.Document {
    return this.protocol.documentObject
  }

  /** The refs of the document that a merge keeps as refs (`parse.intersections`); `undefined` under `merge`. */
  get keptRefs(): KeptRefs | undefined {
    this.#keptRefs ??= {
      value: toKeptRefs({
        input: this.#input,
        documentObject: this.documentObject,
        setting: this.system.intersections,
        toRefs: () => this.#toDocumentRefs()
      })
    }

    return this.#keptRefs.value
  }

  /**
   * @internal
   * Which kinds of position reach each schema of the document, from one walk
   * of the document as the host gave it.
   */
  get schemaPositions(): SchemaPositions {
    this.#schemaPositions ??= new SchemaPositions(this.#input)

    return this.#schemaPositions
  }

  /**
   * The `format` of a string schema at `stackTrail`. It is the `format` of
   * the document, with one exception: `binary` is left out where the value
   * can only be text, such as a property of a JSON body or the schema of a
   * query parameter. A string with `format: binary` is a file, and such a
   * position cannot carry one. The string is then a plain string, with a
   * `BINARY_IN_TEXT_POSITION` warning that names the position.
   *
   * A position that can carry bytes keeps the format: `multipart/form-data`,
   * `application/octet-stream`, `*\/*`. A schema that a `$ref` points at is
   * in each position that reaches it ({@link SchemaPositions}). When one of
   * those can carry bytes, the string stays a file for all of them, and the
   * warning names the first that cannot. A schema that no operation reaches
   * is left as written.
   */
  toStringFormat({ format, parent, stackTrail }: ToStringFormatArgs): Maybe<string> {
    if (format !== 'binary') {
      return Maybe.fromUndefined(format)
    }

    const pointer = this.#toDocumentTrail(stackTrail).toJsonPointer()
    const position = this.schemaPositions.around(pointer)

    if (position?.text === undefined) {
      return new Present(format)
    }

    const found = `A string with format "binary" is a file, and the value at '${position.text}' can only be text`
    const result = position.bytes
      ? 'It stays a file, because a position that can carry bytes uses the schema too.'
      : 'It is read as a plain string.'

    this.logIssueNoKey({
      level: 'warning',
      type: 'BINARY_IN_TEXT_POSITION',
      message: `${found}. ${result}`,
      parent,
      stackTrail
    })

    return position.bytes ? new Present(format) : nothing
  }

  /**
   * Convenience: returns the `SkmtcParsedDocument` wrapper. Useful for
   * parser code that needs to hand a document to `OasRef` without
   * manually constructing the wrapper.
   */
  get parsedDocument(): SkmtcParsedDocument {
    return { type: 'oas', value: this.protocol.oasDocument }
  }

  /**
   * Runs the parse step and returns the result wrapped in
   * {@link SkmtcParsedDocument}. The walk runs under `stackTrail`, so
   * issue locations start with its frames; pruning removes those frames
   * before it reads a trail as a document address.
   */
  parse(stackTrail: StackTrail): SkmtcParsedDocument {
    this.#rootFrames = stackTrail.stackTrail

    const oasState = this.protocol
    const documentObject: unknown = oasState.documentObject

    // A caller without types can pass a string or another value. An object
    // with no `openapi` version is left to `toOasDialect`, which names it.
    if (!isPlainObject(documentObject)) {
      throw new Error('The document is not an OpenAPI document: Skmtc reads only OpenAPI 3.0, 3.1 and 3.2')
    }

    // The ONE place the OpenAPI version is examined: pick the dialect's
    // parser tree. Everything downstream is version-specific code living
    // in its own tree (v3-0 / v3-1 / v3-2) and never re-checks the version.
    const dialect = toOasDialect(oasState.documentObject.openapi)
    this.#dialect = dialect
    this.#splitSchemaForms()
    switch (dialect) {
      case '3.0':
        oasState.oasDocument.fields = toDocumentFieldsV3({
          documentObject: oasState.documentObject,
          stackTrail,
          context: this
        })
        this.#parseRefTargets(toRefTargetV3)
        break
      case '3.1':
        oasState.oasDocument.fields = toDocumentFieldsV31({
          documentObject: oasState.documentObject,
          stackTrail,
          context: this
        })
        this.#parseRefTargets(toRefTargetV31)
        break
      case '3.2':
        oasState.oasDocument.fields = toDocumentFieldsV32({
          documentObject: oasState.documentObject,
          stackTrail,
          context: this
        })
        this.#parseRefTargets(toRefTargetV32)
        break
      default: {
        const _exhaustive: never = dialect
        throw new Error(`Unhandled OAS dialect: ${JSON.stringify(_exhaustive)}`)
      }
    }
    oasState.oasDocument.addSchemas(
      Object.fromEntries([...this.#extractedByKey].map(([key, { value }]) => [key, value])),
      Object.fromEntries([...this.#extractedByKey].map(([key, { origin }]) => [key, origin]))
    )
    // A document that `extractInlineSchemas` wrote has the schemas as components, with the marker.
    recordExtractedSchemas(oasState.oasDocument, toMarkedSchemaOrigins(oasState.documentObject))
    recordSchemaForms(oasState.oasDocument, this.#forms)
    this.#checkRefs()
    this.removeErroredItems()

    // A run that gives files early builds its operations and component
    // schemas again when a generator reads them (`BuiltOnRead`).
    if (isPlannedParse(this)) {
      setDocumentSource(oasState.oasDocument, {
        toOperation: place => this.#rebuildOperation(place),
        toSchema: name => this.#rebuildSchema(name)
      })
    }

    return { type: 'oas', value: oasState.oasDocument }
  }

  /**
   * Builds the operation at `place` again from the input document, with its
   * path item, at the trail pass 1 parsed it at. The path-level parameters
   * pass 1 took out of the path item are taken out again. It records nothing.
   */
  #rebuildOperation({ path, method }: OperationPlace): OasOperation {
    const pathItem = this.documentObject.paths?.[path]

    if (!isPlainObject(pathItem)) {
      throw new Error(`Cannot build the operation '${method.toUpperCase()} ${path}' again: the document has no such path`)
    }

    const args = {
      path,
      pathItem,
      method,
      stackTrail: new StackTrail([...this.#rootFrames, 'paths', path]),
      context: this
    }

    const [operation] = this.#whileRebuilding(() => {
      switch (this.#dialect) {
        case '3.0':
          return toPathOperationsV3(args)
        case '3.1':
          return toPathOperationsV31(args)
        case '3.2':
          return toPathOperationsV32(args)
        default:
          throw new Error('Cannot build an operation again before the document is parsed')
      }
    })

    if (operation === undefined) {
      throw new Error(`Cannot build the operation '${method.toUpperCase()} ${path}' again: it does not parse`)
    }

    this.#removedPathParameters
      .get(path)
      ?.forEach(removed => removePathParameter(operation.pathItem, removed))

    return operation
  }

  /**
   * Builds the component schema `name` again from the input document, at the
   * trail pass 1 parsed it at. An extracted schema has the trail of its
   * position. It records nothing.
   */
  #rebuildSchema(name: RefName): OasSchema | OasRef<'schema'> {
    const extracted = this.#extractedByKey.get(name)
    const schemas = this.documentObject.components?.schemas
    const schema = extracted?.schema ?? (isPlainObject(schemas) && Object.hasOwn(schemas, name) ? schemas[name] : undefined)

    if (schema === undefined) {
      throw new Error(`Cannot build the schema '${name}' again: the document has no such schema`)
    }

    const segments = extracted ? fromJsonPointer(extracted.pointer) ?? [] : ['components', 'schemas', name]
    const args = { schema, stackTrail: new StackTrail([...this.#rootFrames, ...segments]), context: this }

    this.#rebuiltPointer = extracted?.pointer

    try {
      return this.#whileRebuilding(() => {
        switch (this.#dialect) {
          case '3.0':
            return toSchemaV3(args)
          case '3.1':
            return toSchemaV31(args)
          case '3.2':
            return toSchemaV32(args)
          default:
            throw new Error('Cannot build a schema again before the document is parsed')
        }
      })
    } finally {
      this.#rebuiltPointer = undefined
    }
  }

  /**
   * Parses a schema with `read`, unless the parser is inside a schema with
   * the same content: a merge that follows each `$ref`
   * (`parse.intersections: 'merge'`) has led back to it. The position then
   * gets a ref to that schema, which is the same schema, so nothing is lost
   * and the parse ends.
   *
   * A schema that is found inside itself needs a name. One that is a
   * component, or that a `$ref` of the document points at, has one. Any other
   * becomes a component schema, as `extractSchema` makes one, and its own
   * position gets the ref to it, whatever the kind of the schema.
   *
   * A later position in the same component, operation or webhook that has the
   * content of a recursive schema gets a ref to it too. Without this, `n`
   * properties that each `allOf` the schema they are in would parse once for
   * each order of the `n`.
   */
  readRecursive({ schema, stackTrail, read }: ReadRecursiveArgs): OasSchema | OasRef<'schema'> {
    const written = this.#toDocumentTrail(stackTrail).stackTrail
    // A step of the schema that is read already, such as its merged `allOf`, has the position of that schema.
    const innermost = this.#openSchemas.at(-1)
    const around = innermost !== undefined && isStepOf(written, innermost.segments) ? innermost : undefined
    const { segments, pointer } = around ?? { segments: written, pointer: toJsonPointer(written) }
    const isSame = (other: OpenSchema): boolean => isDeepEqual(other.schema, schema)
    const open = this.#openSchemas.find(isSame)

    if (open !== undefined) {
      return this.#toRecursiveRef(open, stackTrail)
    }

    const known = this.#recursiveSchemas.get(toHolderPointer(segments))?.find(isSame)

    if (known !== undefined && known.pointer !== pointer) {
      return this.#toRecursiveRef(known, stackTrail)
    }

    const reading: OpenSchema = known ?? { schema, segments, pointer, $ref: nothing }

    this.#openSchemas.push(reading)

    try {
      const value = read()

      if (around !== undefined) {
        // The schema that this is a step of has the same value, so it is the one that gets the name.
        around.$ref = Nothing.is(around.$ref) ? reading.$ref : around.$ref

        return value
      }

      return value.isRef() || Nothing.is(reading.$ref) || this.#hasOwnModel(pointer)
        ? value
        : this.#toExtractedRef({ value, schema, stackTrail, origin: 'structure' })
    } catch (error) {
      // A ref inside the schema names it, and it has failed: what holds the ref goes with it, as for a component.
      reading.$ref.map($ref => this.registerRefError(error, toRefKey(toRefParts({ $ref })), stackTrail.toString()))

      throw error
    } finally {
      this.#openSchemas.pop()
    }
  }

  /** A ref, at `stackTrail`, to a schema that was found inside itself. */
  #toRecursiveRef(target: OpenSchema, stackTrail: StackTrail): OasRef<'schema'> {
    const $ref = target.$ref.valueOrElse(() => this.#toRecursiveName(target))
    const ref = this.withStackTrail(stackTrail, () => new OasRef({ refType: 'schema', $ref }, this))

    this.registerOasRef(stackTrail.clone(), ref)

    return ref
  }

  /** Gives a schema that was found inside itself its `$ref`, and keeps the schema for the later positions with its content. */
  #toRecursiveName(target: OpenSchema): string {
    const { schema, segments, pointer } = target
    const holder = toHolderPointer(segments)
    const isNamed = this.#isSchemaComponent(pointer) || this.#refTarget === pointer || this.#isRefTarget({ pointer, schema })
    const $ref = isNamed ? toWrittenPointer(pointer) : toWrittenSchemaRef(this.#toKeyAt({ segments, pointer }))

    if (!isNamed) {
      this.#promisedKeys.set(pointer, toRefParts({ $ref }).refName)
    }

    target.$ref = new Present($ref)
    this.#recursiveSchemas.set(holder, [...(this.#recursiveSchemas.get(holder) ?? []), target])

    return $ref
  }

  /** True when the parser gives the schema at `pointer` as a model, and not as a part of another one. */
  #hasOwnModel(pointer: string): boolean {
    return this.#isSchemaComponent(pointer) || this.#refTarget === pointer || this.#rebuiltPointer === pointer
  }

  /** True for the pointer of a component schema of the document. */
  #isSchemaComponent(pointer: string): boolean {
    return pointer.startsWith('#/components/schemas/') && fromJsonPointer(pointer)?.length === 3
  }

  /**
   * What a position that holds a schema gets. The parser parses the schema
   * first. An object, a union and an intersection become a component schema,
   * and the position gets a ref to it. So does a string or a number with an
   * `enum` of two values or more. A generator then gets such a schema as a
   * model with a ref, and never inline. A scalar and an array stay, and so
   * does a ref.
   *
   * A schema that a `$ref` of the document points at
   * (`#/components/schemas/Pet/properties/owner`) does not become a
   * component. Its position gets that `$ref`, and the schema is the target of
   * it, so it is one model.
   */
  extractSchema({ value, schema, stackTrail }: ExtractSchemaArgs): OasFlatSchema | OasRef<'schema'> {
    if (value.isRef()) {
      return value
    }

    switch (value.type) {
      case 'object':
      case 'union':
      case 'intersection':
        return this.#toExtractedRef({ value, schema, stackTrail, origin: 'structure' })
      case 'string':
      case 'integer':
      case 'number':
        return isEnum(value.enums) ? this.#toExtractedRef({ value, schema, stackTrail, origin: 'structure' }) : value
      case 'array':
      case 'boolean':
      case 'unknown':
        return value
      default: {
        const unhandled: never = value

        throw new Error(`Unhandled schema: ${JSON.stringify(unhandled)}`)
      }
    }
  }

  /**
   * What the `schema` of a media type gets: a ref, whatever the kind of the
   * schema. `value` is what {@link extractSchema} gave for the position. A
   * scalar and an array, which stay at any other position, become a
   * component schema here. So a generator gets each body, each response and
   * each `content` of a parameter or of a header as a model with a ref.
   */
  extractMediaTypeSchema({ value, schema, stackTrail }: ExtractSchemaArgs): OasRef<'schema'> {
    return value.isRef() ? value : this.#toExtractedRef({ value, schema, stackTrail, origin: 'root' })
  }

  /**
   * Makes `value` a component schema, and gives a ref to it. A schema that a
   * `$ref` of the document points at gets that `$ref`: `#parseRefTargets`
   * parses its target.
   */
  #toExtractedRef({ value, schema, stackTrail, origin }: ToExtractedRefArgs): OasRef<'schema'> {
    const segments = this.#toDocumentTrail(stackTrail).stackTrail
    const pointer = toJsonPointer(segments)
    const $ref = this.#isRefTarget({ pointer, schema })
      ? toWrittenPointer(pointer)
      : toWrittenSchemaRef(this.#toExtractedKeyAt({ value, schema, segments, pointer, origin }))
    const ref = this.withStackTrail(stackTrail, () => new OasRef({ refType: 'schema', $ref }, this))

    if (isScalar(value)) {
      markScalarRef(ref)
    }

    this.registerOasRef(stackTrail.clone(), ref)

    return ref
  }

  /** Each `$ref` object of the document, from one walk of it. */
  #toDocumentRefs(): readonly RawRef[] {
    this.#documentRefs ??= toDocumentRefs(this.#input)

    return this.#documentRefs
  }

  /** True when a `$ref` of the document points at `pointer`, and the document has `schema` there. */
  #isRefTarget({ pointer, schema }: Pick<Extracted, 'pointer' | 'schema'>): boolean {
    this.#refPointers ??= toRefPointers(this.#toDocumentRefs())

    return this.#refPointers.has(pointer) && this.#isInDocument({ pointer, schema })
  }

  /**
   * The key of the component schema that `value` is, and keeps the schema
   * under it. The key is that of `toInlineSchemaKey`. A position that the
   * parser reads a second time has the key it got.
   */
  #toExtractedKeyAt({ value, schema, segments, pointer, origin }: ToExtractedKeyAtArgs): string {
    const key = this.#toKeyAt({ segments, pointer })

    if (!this.#extracted.has(pointer)) {
      const extracted = { key, pointer, schema, value, origin }
      const holder = toHolderPointer(segments)
      const within = this.#extractedByHolder.get(holder)

      this.#extracted.set(pointer, extracted)
      this.#extractedByKey.set(key, extracted)

      if (within === undefined) {
        this.#extractedByHolder.set(holder, [extracted])
      } else {
        within.push(extracted)
      }
    }

    return key
  }

  /** The key of the component schema for a position: the one that the position has, or a new one. */
  #toKeyAt({ segments, pointer }: ToKeyAtArgs): string {
    const known = this.#extracted.get(pointer)?.key ?? this.#promisedKeys.get(pointer)

    if (known !== undefined) {
      return known
    }

    // A part that is built again records nothing: pass 1 gave each of its positions a key.
    if (this.#rebuilding) {
      throw new Error(`Cannot build the schema at '${pointer}' again: pass 1 did not read it`)
    }

    return this.#toExtractedKey({
      wanted: toInlineSchemaKey({
        segments,
        // A read for a name marks no kept refs, so it reads the input and not `documentObject`.
        document: this.#input,
        toRootKey: root => this.#toRootKey(root),
        cache: this.#keyCache
      }),
      root: pointer
    })
  }

  /**
   * Each position of the document that the parse gave a ref to a component
   * schema, in the order of the parse: a schema comes after the schemas
   * below it. A schema that the parse removed with what it was in is left
   * out.
   */
  get extracted(): ExtractedSchema[] {
    return this.#toKeptExtracted().map(({ key, pointer }) => ({ key, pointer }))
  }

  /**
   * @internal
   * The extracted schemas that `extractInlineSchemas` moves into the
   * components of the document. It moves a schema only when a parse of the
   * changed document gives what a parse of this one gives. So three kinds of
   * schema stay where they are, and the parser extracts them in each run:
   *
   * - A schema that the document does not have at the pointer. The parser
   *   made it from others, as it merges an `allOf` or reads the members of
   *   a union.
   * - A schema with a parse error at or below it. Under `paths` the parser
   *   removes only what fails. In a component it removes the component, and
   *   what uses that.
   * - A string, a number, a boolean or a schema with no type that a `*\/*`
   *   body has. A `$ref` there says that the body is JSON.
   */
  toMovable(): MovableSchema[] {
    const failed = new Set(
      this.issues.flatMap(issue => {
        const pointer = issue.level === 'error' ? this.#toDocumentLocation(issue) : undefined

        // An issue in a form is at the component that the author wrote: it is in each form of that component.
        return pointer === undefined
          ? []
          : this.#toFormPointers(pointer).flatMap(place => [place, ...toPointersAbove(place)])
      })
    )

    return this.#toKeptExtracted()
      .filter(
        extracted =>
          this.#isInDocument(extracted) &&
          !failed.has(extracted.pointer) &&
          !(isScalar(extracted.value) && isAnyMediaTypeSchema(extracted.pointer))
      )
      .map(({ key, pointer, origin }) => ({ key, pointer, origin }))
  }

  /** `pointer`, and the same place in each form of the component that it is in. */
  #toFormPointers(pointer: string): string[] {
    const [components, bucket, source, ...below] = fromJsonPointer(pointer) ?? []
    const formKeys =
      components === 'components' && bucket === 'schemas'
        ? Object.keys(this.#forms).filter(key => this.#forms[key]?.source === source)
        : []

    return [pointer, ...formKeys.map(key => toJsonPointer(['components', 'schemas', key, ...below]))]
  }

  /** The extracted schemas that the parse did not remove. */
  #toKeptExtracted(): Extracted[] {
    return [...this.#extracted.values()].filter(({ pointer }) => !this.#removedExtracted.has(pointer))
  }

  /**
   * True when the document has the schema at its pointer: the two are equal.
   * A schema that the parser made from others has a trail that is no pointer
   * of the document: a member of a union with the keywords next to the union
   * merged in is at `…/oneOf/merged/1`.
   */
  #isInDocument({ pointer, schema }: Pick<Extracted, 'pointer' | 'schema'>): boolean {
    return isDeepEqual(toRawRefTarget(this.#input, fromModelKey(pointer)), schema)
  }

  /**
   * The first of `wanted`, `wanted2`, `wanted3`, … that no component schema
   * has, and that `#toRootKey` keeps for no other body, response or
   * parameter than the one at `root`.
   */
  #toExtractedKey({ wanted, root }: RootKey): string {
    return toFreeKey(wanted, key => {
      const owner = this.#rootPointers.get(key)

      return this.#isComponentKey(key) || (owner !== undefined && owner !== root)
    })
  }

  /** True when a component schema of the document, or an extracted schema, has `key`. */
  #isComponentKey(key: string): boolean {
    const schemas = this.documentObject.components?.schemas

    return (isPlainObject(schemas) && Object.hasOwn(schemas, key)) || this.#extractedByKey.has(key) || [...this.#promisedKeys.values()].includes(key)
  }

  /**
   * The key of a body, a response or a parameter: the first of `wanted`,
   * `wanted2`, … that is free. The parser reads the schemas below a schema
   * before the schema, so the key is kept here from the first of them. Each
   * schema below then has the key that the schema above gets.
   */
  #toRootKey({ wanted, root }: RootKey): string {
    const known = this.#rootKeys.get(root)

    if (known !== undefined) {
      return known
    }

    const key = toFreeKey(wanted, candidate => this.#isComponentKey(candidate) || this.#rootPointers.has(candidate))

    this.#rootKeys.set(root, key)
    this.#rootPointers.set(key, root)

    return key
  }

  /**
   * Removes each extracted schema whose position is below `pointer`: what it
   * was in is removed. It gives the ref key of each, so the caller removes
   * what refers to one from another place.
   *
   * A schema below a ref target that is kept stays: another operation uses
   * it through that target (`#/paths/~1pets/get/parameters/0`). It goes when
   * the target is removed.
   */
  #removeExtractedBelow(pointer: string): string[] {
    const segments = fromJsonPointer(pointer) ?? []
    const within =
      segments.length < 3 ? [...this.#extracted.values()] : (this.#extractedByHolder.get(toHolderPointer(segments)) ?? [])
    const isKeptByRefTarget = (position: string): boolean =>
      this.#refTargets.size > 0 &&
      toPointersAbove(position).some(
        above => above.length > pointer.length && this.protocol.oasDocument.toRefTarget(above) !== undefined
      )

    return within.flatMap(({ key, pointer: position }) => {
      if (!position.startsWith(`${pointer}/`) || this.#removedExtracted.has(position) || isKeptByRefTarget(position)) {
        return []
      }

      this.#removedExtracted.add(position)
      this.protocol.oasDocument.removeItem(new StackTrail(['components', 'schemas', key]))

      return [toRefKey(toRefParts({ $ref: toWrittenSchemaRef(key) }))]
    })
  }

  /** Runs `fn` with {@link #rebuilding} set. */
  #whileRebuilding<T>(fn: () => T): T {
    const previous = this.#rebuilding
    this.#rebuilding = true
    try {
      return fn()
    } finally {
      this.#rebuilding = previous
    }
  }

  /**
   * Removes every item that depends on a ref with a registered error.
   *
   * OAS: a component with an error is removed, even when the error is in
   * one of its properties. Each consumer of a removed component is removed
   * too. A consumer that is itself a component (its trail starts
   * `components:<bucket>:<name>`) has its own consumers removed next, at any
   * depth.
   *
   * Each removed consumer yields one `INVALID_DEPENDENCY_REF` at its
   * location. The message names the ref it depends on and the error that
   * started the removal; that error is the `cause`.
   *
   * A `paths:P:M:…` consumer trail resolves to the whole operation, so an
   * operation is removed even when the ref is only in a response it does
   * not generate from.
   */
  removeErroredItems(): void {
    const pending = [...this.#refErrors].flatMap(([refKey, [rootCause]]) =>
      rootCause === undefined ? [] : [{ refKey, rootCause }]
    )
    const toPending = (refKeys: string[], rootCause: RefError) => refKeys.map(refKey => ({ refKey, rootCause }))

    // A removed item takes the schemas that were extracted from it. What refers to one of those is removed next.
    pending.push(...pending.flatMap(({ refKey, rootCause }) => toPending(this.#removeComponent(refKey), rootCause)))

    // `pending` grows while it is walked: each removed component queues its own consumers.
    for (const { refKey, rootCause } of pending) {
      for (const { consumer, refTarget } of this.#refConsumers.get(refKey) ?? []) {
        // The ref is inside a ref target: the target is removed, and what refers to it next.
        if (refTarget !== undefined) {
          if (this.oasDocument.removeRefTarget(refTarget) !== undefined) {
            this.#inRefTarget(refTarget, () =>
              this.#logDependencyIssue({ location: consumer.toString(), refKey, rootCause })
            )
            pending.push(...toPending([refTarget, ...this.#removeExtractedBelow(refTarget)], rootCause))
          }
          continue
        }

        const documentTrail = this.#toDocumentTrail(consumer)
        const { locations, extracted } = this.#removeConsumer(consumer, documentTrail)

        locations.forEach(location => this.#logDependencyIssue({ location, refKey, rootCause }))

        // A removed consumer that is a component has consumers of its own.
        // `removeItem` finds a component only once, so each is queued once and a cycle ends.
        const removedRefKey = locations.length > 0 ? documentTrail.toStackRef() : undefined

        pending.push(...toPending([...(removedRefKey === undefined ? [] : [removedRefKey]), ...extracted], rootCause))
      }
    }
  }

  /**
   * Removes the OAS component a `#/components/<bucket>/<name>` ref key names,
   * or the ref target `#parseRefTargets` kept under the key, with the schemas
   * that were extracted from it. It gives the ref key of each of those.
   */
  #removeComponent(refKey: string): string[] {
    if (this.#refTargets.has(refKey)) {
      this.protocol.oasDocument.removeRefTarget(refKey)

      // The key of a ref target is its pointer.
      return this.#removeExtractedBelow(refKey)
    }

    const match = /^#\/components\/([^/]+)\/(.+)$/.exec(refKey)

    if (!match) {
      return []
    }

    const [, bucket = '', name = ''] = match

    this.protocol.oasDocument.removeItem(new StackTrail(['components', bucket, name]))

    // A ref key has the name of the component as it is. A pointer has `/` and `~` in it escaped.
    return this.#removeExtractedBelow(toJsonPointer(['components', bucket, name]))
  }

  /**
   * Parses the target of each ref that does not point at a component
   * (`#/components/schemas/Pet/properties/tag`, `#/paths/~1pets/get/parameters/0`),
   * once, at its own position, and keeps it on the document under its key,
   * so the ref resolves. A target holds refs of its own, which may point at
   * more targets: the groups of written refs grow while they are walked, and
   * a `Map` iterator visits a group added while it runs, so those are parsed
   * too. The places of one group write one `$ref`, so its first ref stands
   * for them.
   *
   * A pointer that leads nowhere is left to `#checkRefs`, which reports it as
   * naming nothing. A target that fails to parse removes what holds a ref to
   * it, as a component that fails does.
   */
  #parseRefTargets(toRefTarget: ToRefTarget): void {
    const { oasDocument, documentObject } = this.protocol

    for (const { ref } of this.#refGroups.values()) {
      const key = toRefKey(ref)

      // A ref to a component, of its own kind or not, is resolved in
      // `components`; `#checkRefs` reports one of the wrong kind.
      if (
        ref.refName === '' ||
        toRefPathBucket(ref.refPath) !== undefined ||
        this.#refTargets.has(key)
      ) {
        continue
      }

      const value = toRawRefTarget(documentObject, ref)

      if (!isPlainObject(value)) {
        continue
      }

      this.#refTargets.add(key)

      const parent = new StackTrail([...this.#rootFrames, ...toRefPathSegments(ref.refPath)])

      const target = this.#inRefTarget(key, () =>
        tryParseAt({
          stackTrail: parent,
          key: ref.refName,
          context: this,
          type: toInvalidType(ref.refType),
          parent: value,
          fn: () =>
            toRefTarget({
              refType: ref.refType,
              name: ref.refName,
              value,
              stackTrail: parent,
              context: this
            })
        })
      )

      if (target !== undefined) {
        oasDocument.setRefTarget(key, target)
      }
    }
  }

  /**
   * Runs `fn` for the ref target kept under `key`, or for the document's own
   * walk when `key` is `undefined`. While it runs, errors and refs are
   * registered for that target, and not for the component or operation its
   * position is in, and an issue that repeats one already logged is dropped:
   * the document's walk reads most targets too.
   */
  #inRefTarget<T>(key: string | undefined, fn: () => T): T {
    const previous = this.#refTarget
    this.#refTarget = key
    try {
      return fn()
    } finally {
      this.#refTarget = previous
    }
  }

  /**
   * True when another form of the same component, or the component as
   * written, gave this issue already.
   * The forms of a component have the faults of the component, and each is
   * reported one time. The message does not count: it can print the schema,
   * which differs between the forms. So the second issue of a level and a
   * type at a place is a repeat when another form gave two. A string with
   * `format: binary` can stay a file in one form and be plain in the other:
   * those are two issues.
   */
  #isFormRepeat({ level, type, location, message }: ParseIssue, formKey: string | undefined): boolean {
    if (formKey === undefined) {
      return false
    }

    const result = type === 'BINARY_IN_TEXT_POSITION' ? String(message.endsWith('It is read as a plain string.')) : ''
    const place = [level, type, location, result].join('\u0000')
    const counts = this.#formIssueCounts.get(place) ?? new Map<string, number>()
    const count = (counts.get(formKey) ?? 0) + 1

    counts.set(formKey, count)
    this.#formIssueCounts.set(place, counts)

    return [...counts].some(([key, given]) => key !== formKey && given >= count)
  }

  /** Keeps an issue, and says whether it was new (see {@link #inRefTarget}). */
  #addIssue(issue: ParseIssue, formKey: string | undefined): boolean {
    const identity = toIssueIdentity(issue)

    if ((this.#refTarget !== undefined && this.#issueIdentities.has(identity)) || this.#isFormRepeat(issue, formKey)) {
      return false
    }

    this.#issueIdentities.add(identity)
    this.issues.push(issue)

    return true
  }

  /**
   * Removes the item `consumer` sits in and returns the location of each
   * removed item: `consumer` itself, or for a path-level parameter
   * (`paths:<path>:parameters:<index>:…`, `webhooks:<name>:parameters:<index>:…`)
   * each operation on that path that the parameter applies to.
   */
  #removeConsumer(consumer: StackTrail, documentTrail: StackTrail): Removed {
    const [first, , third] = documentTrail.stackTrail

    if ((first === 'paths' || first === 'webhooks') && third === 'parameters') {
      return this.#removePathParameterConsumer(consumer, documentTrail)
    }

    if (this.protocol.oasDocument.removeItem(documentTrail) === undefined) {
      return nothingRemoved
    }

    return {
      locations: [consumer.toString()],
      extracted: this.#removeExtractedBelow(toHolderPointer(documentTrail.stackTrail))
    }
  }

  /**
   * A broken path-level parameter applies to every operation on the path
   * except one whose own `parameters` override it by `name` and `in`, the
   * rule `isDroppedByPathParameter` uses for an inline entry. The operations
   * it applies to are removed. The entry is taken out of the shared path item,
   * so the operations that stay hold no ref to it.
   */
  #removePathParameterConsumer(consumer: StackTrail, documentTrail: StackTrail): Removed {
    const { oasDocument, documentObject } = this.protocol
    const [first, second, , index] = documentTrail.stackTrail
    const prefix = consumer.stackTrail.slice(
      0,
      consumer.stackTrail.length - documentTrail.stackTrail.length
    )

    const items: unknown =
      first === 'paths'
        ? documentObject.paths
        : 'webhooks' in documentObject
          ? documentObject.webhooks
          : undefined
    const rawPathItem = isPlainObject(items) ? items[second] : undefined
    const rawEntries =
      isPlainObject(rawPathItem) && Array.isArray(rawPathItem.parameters)
        ? rawPathItem.parameters
        : []
    const rawEntry: unknown = rawEntries[Number(index)]
    const entryRef =
      isPlainObject(rawEntry) && typeof rawEntry.$ref === 'string' ? rawEntry.$ref : undefined
    const nameAndIn = toNameAndIn(
      entryRef === undefined
        ? rawEntry
        : toRawRefTarget(documentObject, toRefParts({ $ref: entryRef }))
    )
    const broken = [{ location: documentTrail.toString(), message: '', ...nameAndIn }]
    const removed = { entryRef, ...nameAndIn }

    // An operation built again later gets a path item of its own, which loses the entry the same way.
    if (first === 'paths') {
      this.#removedPathParameters.set(second, [...(this.#removedPathParameters.get(second) ?? []), removed])
    }

    const operations =
      first === 'paths'
        ? oasDocument.operations.filter(({ path }) => path === second)
        : oasDocument.webhooks.filter(({ name }) => name === second)

    const removedMethods = operations.flatMap(({ method, pathItem }) => {
      const rawOperation = isPlainObject(rawPathItem) ? rawPathItem[method] : undefined

      if (toApplyingBrokenParameter({ broken, operation: rawOperation }) === undefined) {
        removePathParameter(pathItem, removed)
        return []
      }

      return oasDocument.removeItem(new StackTrail([first, second, method])) === undefined ? [] : [method]
    })

    return {
      locations: removedMethods.map(method => new StackTrail([...prefix, first, second, method]).toString()),
      // The schemas of the entry go with it, and those of each removed operation.
      extracted: [documentTrail.stackTrail.slice(0, 4), ...removedMethods.map(method => [first, second, method])].flatMap(
        segments => this.#removeExtractedBelow(toJsonPointer(segments))
      )
    }
  }

  #logDependencyIssue({ location, refKey, rootCause }: LogDependencyIssueArgs): void {
    const { error } = rootCause
    const errorMessage = error instanceof Error ? error.message : String(error)
    const at = rootCause.location === undefined ? '' : ` at '${rootCause.location}'`
    const message = `Depends on '${this.#toWrittenRefKey(refKey)}', removed because of the error${at}: ${errorMessage}`

    // `logIssueAt` serializes the cause.
    this.logIssueAt({
      protocol: 'oas',
      level: 'error',
      type: 'INVALID_DEPENDENCY_REF',
      location,
      message,
      cause: error
    })
  }

  /**
   * Where `issue` is in the input document, without the run's frames, as a
   * JSON Pointer (`#/paths/~1owners/get`).
   */
  #toDocumentLocation({ location }: LogIssueAtArgs): string {
    return this.#toDocumentTrail(StackTrail.fromString(location)).toJsonPointer()
  }

  /**
   * `stackTrail` without the frames `parse()` was called with, so it starts
   * at a document key (`components`, `paths`). A trail
   * that does not start with those frames, such as one `log()` builds from a
   * location, is returned unchanged.
   */
  #toDocumentTrail(stackTrail: StackTrail): StackTrail {
    const frames = stackTrail.stackTrail
    const start = this.#toDocumentStart(frames)

    return start > 0 ? new StackTrail(frames.slice(start)) : stackTrail
  }

  /** How many of `frames` are the frames `parse()` was called with: `0` when `frames` do not start with them. */
  #toDocumentStart(frames: readonly string[]): number {
    const rootFrames = this.#rootFrames
    const startsWithRoot =
      rootFrames.length > 0 &&
      frames.length >= rootFrames.length &&
      rootFrames.every((frame, index) => frames[index] === frame)

    return startsWithRoot ? rootFrames.length : 0
  }

  /**
   * Run `fn` with `currentStackTrail` set to the given trail; restore
   * the previous value afterwards (try/finally semantics). Factories
   * wrap schema-construction in this so `OasBase` can snapshot the
   * trail off the context without each factory threading it
   * explicitly into the constructor.
   *
   * @example
   * ```ts
   * import { nothing, Present } from '@skmtc/core/Nothing'
   * import { OasBoolean } from '@skmtc/core/OasBoolean'
   * import type { ParseContext } from '@skmtc/core/ParseContext'
   * import type { StackTrail } from '@skmtc/core/StackTrail'
   *
   * declare const context: ParseContext
   * declare const stackTrail: StackTrail
   *
   * const schema = context.withStackTrail(stackTrail, () =>
   *   new OasBoolean(
   *     { title: new Present('Active'), description: nothing, example: nothing, enums: nothing, default: nothing },
   *     context
   *   )
   * )
   * ```
   */
  withStackTrail<T>(stackTrail: StackTrail, fn: () => T): T {
    const prev = this.currentStackTrail
    this.currentStackTrail = stackTrail
    try {
      return fn()
    } finally {
      this.currentStackTrail = prev
    }
  }

  /**
   * @internal
   * What each subject of the parsed document can reach through `$ref`s, read
   * from the refs this parse read. Call it once, when the document is parsed:
   * in a run that gives files early, it then lets go of the ref checks.
   */
  toReach(): Reach {
    const rootDepth = this.#rootFrames.length

    const reach = new Reach(
      this.#toWrittenRefs().flatMap(({ consumer, ref, refTarget }) => {
        const place = consumer.stackTrail.slice(rootDepth)
        const model = this.#toExtractedAbove(place)

        // A ref inside an extracted schema is also a ref of that model, so the model reaches what it names.
        return [{ ref, place, refTarget }, ...(model === undefined ? [] : [{ ref, place, refTarget: model }])]
      })
    )

    if (isPlannedParse(this)) {
      this.#releaseRefChecks()
    }

    return reach
  }

  /** The ref key of the nearest extracted schema that the place `frames` is inside, or `undefined`. */
  #toExtractedAbove(frames: readonly string[]): string | undefined {
    if (this.#extracted.size === 0) {
      return undefined
    }

    const above = toPointersAbove(toJsonPointer(frames)).find(
      pointer => this.#extracted.has(pointer) && !this.#removedExtracted.has(pointer)
    )
    const key = above === undefined ? undefined : this.#extracted.get(above)?.key

    return key === undefined ? undefined : toRefKey(toRefParts({ $ref: toWrittenSchemaRef(key) }))
  }

  /**
   * Lets go of what the ref checks read: each ref and its place, the
   * consumers of each ref, the ref errors and the identities of the issues.
   * Only the parse reads them, and {@link toReach}. In a run that gives files
   * early, the document's source keeps this context alive until the run ends.
   */
  #releaseRefChecks(): void {
    this.#refGroups = new Map()
    this.#refOrders = new WeakMap()
    this.#refConsumers = new Map()
    this.#refErrors = new Map()
    this.#issueIdentities = new Set()
  }

  /**
   * Register a `$ref`-style consumer site, keyed by a ref string such as
   * `#/components/schemas/User`.
   */
  registerRef(consumer: StackTrail, refKey: string): void {
    if (this.#rebuilding) {
      return
    }

    this.#addRefConsumer(refKey, { consumer, refTarget: this.#refTarget })
  }

  #addRefConsumer(refKey: string, refConsumer: RefConsumer): void {
    const existing = this.#refConsumers.get(refKey)
    if (existing) {
      existing.push(refConsumer)
    } else {
      this.#refConsumers.set(refKey, [refConsumer])
    }
  }

  /**
   * Register an OAS `$ref` at its consumer site, as {@link registerRef}
   * does, under the key {@link toRefKey} gives its `$ref`, and keep the site,
   * so that once the document is parsed `#checkRefs` can resolve the ref
   * there. The sites that write the same `$ref` as the same kind keep the
   * first such ref (`#refGroups`).
   */
  registerOasRef<T extends OasRefData['refType']>(consumer: StackTrail, ref: OasRef<T>): void {
    if (this.#rebuilding) {
      return
    }

    const place: RefPlace = { consumer, refTarget: this.#refTarget, order: this.#refCount++ }

    this.#addRefConsumer(toRefKey(ref), place)
    this.#refOrders.set(ref, place.order)

    const groupKey = toRefGroupKey(ref)
    const group = this.#refGroups.get(groupKey)

    if (group === undefined) {
      this.#refGroups.set(groupKey, { ref, places: [place] })
    } else {
      group.places.push(place)
    }
  }

  /** Each written ref with its place, in the order the parse read them. */
  #toWrittenRefs(): WrittenRef[] {
    return [...this.#refGroups.values()]
      .flatMap(({ ref, places }) => places.map(place => ({ ref, place })))
      .sort((a, b) => a.place.order - b.place.order)
      .map(({ ref, place: { consumer, refTarget } }) => ({ consumer, ref, refTarget }))
  }

  /**
   * Resolves each OAS ref once the document is parsed, at each place it is
   * written, and logs an issue there when it does not resolve:
   *
   * - A ref that names nothing logs `DANGLING_REF`: no component has its
   *   name, or it is part of a loop of `$ref`s (`A` is a `$ref` to `B`, and
   *   `B` to `A`), which never reaches a component. When `skmtc.config.json`
   *   `parse.danglingRefs` lists its kind, it is a warning: the ref stays,
   *   and resolving it throws `DanglingRefError` for the generator to handle.
   *   Otherwise (the default, `[]`, lists none) it is an error, and what holds
   *   the ref is removed, with what uses that.
   * - A ref to a component of the wrong kind, such as a request body that is
   *   a `$ref` to `#/components/schemas/Pet`, logs a `REF_TYPE_MISMATCH`
   *   error, and what holds it is removed: the parser hands a generator what
   *   the place promises, or nothing. Resolving a ref throws no other error.
   *
   * A ref whose target failed to parse is left out: the target's error
   * removes what holds it.
   *
   * Each group's places are found before anything is removed, and visited
   * in parse order. A removal takes out an operation, never a component or
   * a ref target, so it does not change how a ref resolves.
   */
  #checkRefs(): void {
    const failing = [...this.#refGroups.values()]
      .flatMap(group => this.#toFailingPlaces(group))
      .sort((a, b) => a.place.order - b.place.order)

    failing.forEach(({ ref, place: { consumer, refTarget }, error }) =>
      this.#inRefTarget(refTarget, () => {
        if (this.#refErrors.has(toRefKey(ref))) {
          return
        }

        if (!DanglingRefError.is(error)) {
          const message = error instanceof Error ? error.message : String(error)

          this.#removeHolder({
            consumer,
            ref,
            refTarget,
            error,
            type: 'REF_TYPE_MISMATCH',
            message: `${message}, so what holds it is removed.`
          })
        } else if (this.system.danglingRefs?.includes(ref.refType)) {
          this.logIssueNoKey({
            level: 'warning',
            message: `${error.message}. It is kept (parse.danglingRefs lists '${ref.refType}'), and resolving it throws DanglingRefError.`,
            parent: { $ref: ref.$ref },
            stackTrail: consumer,
            type: 'DANGLING_REF'
          })
        } else {
          this.#removeHolder({
            consumer,
            ref,
            refTarget,
            error,
            type: 'DANGLING_REF',
            message: `${error.message}, so what holds it is removed. To keep it, list '${ref.refType}' in parse.danglingRefs.`
          })
        }
      })
    )
  }

  /**
   * The places of a group where its `$ref` does not resolve, each with its
   * error, as `#toRefError` gives it for the ref written there. A ref that
   * names nothing or the wrong kind fails at every place of the group. A
   * loop of `$ref`s fails only at the places of the refs that make it:
   * `OasRef.toLoop` compares refs, and two refs can share one place (the
   * document's walk's and a ref target's), so each ref of the loop is found
   * by its own order (`#refOrders`), not by its trail.
   */
  #toFailingPlaces({ ref, places }: RefGroup): FailingPlace[] {
    try {
      ref.resolveOnce()
    } catch (error) {
      return places.map(place => ({ ref, place, error }))
    }

    // Every ref of the group resolves one step to the same object, so each leads into the same loop.
    const loop = this.#toLoopFrom(ref)

    if (loop === undefined) {
      return []
    }

    const members = new Map(
      loop.flatMap((member): [number, CheckedRef][] => {
        const order = this.#refOrders.get(member)

        return order === undefined ? [] : [[order, member]]
      })
    )

    return places.flatMap(place => {
      const member = members.get(place.order)
      const error = member === undefined ? undefined : this.#toRefError(member)

      return member === undefined || error === undefined ? [] : [{ ref: member, place, error }]
    })
  }

  /**
   * Why `ref` does not resolve where it is written, or `undefined` when it
   * does: what `resolveOnce()` throws, or a `DanglingRefError` when `ref` is
   * part of a loop of `$ref`s (`OasRef.toLoop`).
   *
   * A ref that leads into a loop, or to a ref that names nothing or the
   * wrong kind, resolves here: the refs further on report it where they are
   * written, and what holds them goes with what uses it.
   */
  #toRefError(ref: CheckedRef): unknown {
    try {
      ref.resolveOnce()
    } catch (error) {
      return error
    }

    const loop = this.#toLoopOf(ref)

    return loop === undefined
      ? undefined
      : new DanglingRefError(ref.$ref, { loop: loop.map(({ $ref }) => $ref) })
  }

  /** The loop of `$ref`s that `ref` is part of, or `undefined`. */
  #toLoopOf(ref: CheckedRef): CheckedRef[] | undefined {
    const loop = this.#toLoopFrom(ref)

    return loop?.includes(ref) ? loop : undefined
  }

  /** The loop of `$ref`s that `ref` is part of or leads into, or `undefined`. */
  #toLoopFrom(ref: CheckedRef): CheckedRef[] | undefined {
    try {
      return ref.toLoop()
    } catch {
      // A ref further on names nothing or the wrong kind: it reports that itself.
      return undefined
    }
  }

  /**
   * Logs an error at the place a ref is written and removes what holds it.
   * An error inside a component or a ref target removes it, and what uses it
   * (`removeErroredItems`). What holds the ref outside the components (an
   * operation, a webhook, a path-level parameter) is removed here. Its own
   * location has the error already; an operation that a path-level parameter
   * applies to gets an `INVALID_DEPENDENCY_REF`.
   */
  #removeHolder({ consumer, ref, refTarget, error, type, message }: RemoveHolderArgs): void {
    this.logIssueNoKey({
      level: 'error',
      message,
      cause: error,
      parent: { $ref: ref.$ref },
      stackTrail: consumer,
      type
    })

    const documentTrail = this.#toDocumentTrail(consumer)

    if (refTarget !== undefined || documentTrail.toStackRef() !== undefined) {
      return
    }

    const location = consumer.toString()
    const { locations, extracted } = this.#removeConsumer(consumer, documentTrail)

    // What refers to a schema that was extracted from a removed operation is removed with it (`removeErroredItems`).
    extracted.forEach(refKey => this.registerRefError(error, refKey, location))

    locations
      .filter(removed => removed !== location)
      .forEach(removed =>
        this.#logDependencyIssue({
          location: removed,
          refKey: ref.$ref,
          rootCause: { error, location }
        })
      )
  }

  /**
   * What a merge reads in place of a `$ref` that names nothing: an `allOf`
   * member, or in a `oneOf` or `anyOf`, a member's own `allOf` member or a
   * member merged with the keywords beside the union. When
   * `parse.danglingRefs` lists `allOfMember`, it is `{}`, which
   * adds nothing to the merge (`A & unknown` is `A`), and a `DANGLING_REF`
   * warning at `stackTrail`: the model has no properties from that member.
   * Otherwise it throws `DanglingRefError`, and what holds the `allOf` is
   * removed. It is separate from `schema`: here core decides, at parse, and
   * the generator never sees the member.
   */
  toDanglingAllOfMember({ error, stackTrail }: ToDanglingAllOfMemberArgs): OpenAPIV3.SchemaObject {
    if (!this.system.danglingRefs?.includes('allOfMember')) {
      throw error
    }

    this.logIssueNoKey({
      level: 'warning',
      message: `${error.message}. It is left out of the allOf merge (parse.danglingRefs lists 'allOfMember').`,
      parent: { $ref: error.ref },
      stackTrail,
      type: 'DANGLING_REF'
    })

    return {}
  }

  /**
   * Register an error against a ref key — typically called when the
   * target of a `$ref` (or type reference) fails to parse. `undefined`
   * `refKey` is a deliberate no-op: callers may pass the result of
   * `StackTrail.toStackRef()` directly, which is `undefined` for
   * non-component stack trails. `location` is where the error was logged;
   * each `INVALID_DEPENDENCY_REF` it causes names it.
   */
  registerRefError(error: unknown, refKey: string | undefined, location?: string): void {
    if (!refKey || this.#rebuilding) return
    const refError = { error, location }
    const existing = this.#refErrors.get(refKey)
    if (existing) {
      existing.push(refError)
    } else {
      this.#refErrors.set(refKey, [refError])
    }
  }

  /**
   * Universal issue recorder. Pushes to `issues` and (when not silent)
   * mirrors to the logger. The surface methods funnel here.
   *
   * The log line's message is `<TYPE> at <document location>: <message>`,
   * and its `issue` field holds the issue's fields.
   *
   * `parent` is an optional log-time-only field — surface methods
   * forward the surrounding object so log readers see its shape, not
   * just the leaf address. Stringified here so the logger payload
   * stays JSON-clonable. It is intentionally **not** stored on the
   * persisted `ParseIssue` (which would require clone-safe
   * serialization across the worker boundary and would bloat the
   * manifest).
   */
  logIssueAt(logged: LogIssueAtArgs, parent?: unknown): void {
    // A rebuild logs nothing: pass 1 logged each issue once. Every issue is kept through here.
    if (this.#rebuilding) {
      return
    }

    // An issue in a form names the place that the author wrote.
    const { location, formKey } = this.#toWrittenPlace(logged.location)
    const issue = { ...logged, location, message: this.#toWrittenMessage(logged.message) }
    const added = this.#addIssue(toParseIssue(issue), formKey)

    if (added && !this.silent) {
      const message = `${issue.type} at ${this.#toDocumentLocation(issue)}: ${issue.message}`
      const issueArg = new LogLineIssueArg({
        type: issue.type,
        level: issue.level,
        location: issue.location,
        ...(parent === undefined ? {} : { parent: JSON.stringify(parent) })
      })

      // Each issue is logged at its own level, so a log threshold above
      // DEBUG leaves `debug` issues out.
      switch (issue.level) {
        case 'error':
          this.logger.error(message, issueArg)
          break
        case 'warning':
          this.logger.warn(message, issueArg)
          break
        case 'debug':
          this.logger.debug(message, issueArg)
          break
        default: {
          const _exhaustive: never = issue
          throw new Error(`Unhandled issue level: ${JSON.stringify(_exhaustive)}`)
        }
      }
    }
  }

  // -- StackTrail-based surface ------------------------------------

  logIssue({ key, parent, type, stackTrail, ...issue }: LogIssueArgs): void {
    stackTrail.trace(key, st => this.logIssueNoKey({ parent, type, stackTrail: st, ...issue }))
  }

  logIssueNoKey({ parent, type, stackTrail, ...issue }: LogIssueNoKeyArgs): void {
    const location = stackTrail.toString()
    const protocol = this.protocol.type

    switch (issue.level) {
      case 'error': {
        // Auto-register against the component-shaped ref the trail
        // points at. No-op for non-component trails because `toStackRef`
        // returns `undefined` and `registerRefError` ignores undefined refs.
        this.registerRefError(
          issue.cause ?? issue.message,
          this.#refTarget ?? this.#toDocumentTrail(stackTrail).toStackRef(),
          this.#toWrittenLocation(location)
        )
        this.logIssueAt(
          {
            protocol,
            level: 'error',
            type,
            location,
            message: issue.message,
            cause: issue.cause
          },
          parent
        )
        break
      }
      case 'warning': {
        this.logIssueAt(
          {
            protocol,
            level: 'warning',
            type,
            location,
            message: issue.message
          },
          parent
        )
        break
      }
      case 'debug': {
        this.logIssueAt(
          {
            protocol,
            level: 'debug',
            type,
            location,
            message: issue.message
          },
          parent
        )
        break
      }
      default: {
        const _exhaustive: never = issue
        throw new Error(`Unhandled parse-issue level: ${JSON.stringify(_exhaustive)}`)
      }
    }
  }

  /**
   * Thin convenience for recording an issue at a pre-computed string
   * `location` rather than threading a {@link StackTrail}. Use this
   * for issues whose natural address isn't a tree position, such as
   * catch-all error paths where the parsed entity doesn't exist yet (the
   * parse threw before producing one).
   *
   * For tree-position issues, prefer {@link logIssueNoKey} so the
   * stack trail composes with the surrounding traces.
   *
   * Internally constructs a `StackTrail` with `StackTrail.fromString(location)`
   * and delegates to {@link logIssueNoKey} — the underlying issue
   * recording logic (protocol tagging, optional ref-error
   * auto-registration, logger mirror with parent context) is shared.
   */
  log({ location, parent, type, ...issue }: LogAtArgs): void {
    const stackTrail = StackTrail.fromString(location)
    this.logIssueNoKey({ stackTrail, parent, type, ...issue })
  }

  /**
   * Records one warning per unrecognized key under `parent`.
   *
   * Each skipped key is traced as a child of `stackTrail` so the
   * resulting issue locations point at the offending property, not
   * the parent. `parentType` is used in the message text
   * (`Unexpected property 'foo' in 'SchemaObject'`); `type` defaults
   * to `UNEXPECTED_PROPERTY`.
   */
  logSkippedFields({
    skipped,
    stackTrail,
    parent,
    parentType,
    type = 'UNEXPECTED_PROPERTY'
  }: LogSkippedValuesArgs): void {
    Object.keys(skipped).forEach(key => {
      this.logIssue({
        key,
        stackTrail,
        parent,
        level: 'warning',
        message: `Unexpected property '${key}' in '${parentType}'`,
        type
      })
    })
  }
}
