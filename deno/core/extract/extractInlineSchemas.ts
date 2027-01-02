import type { ExtractedOrigin } from '@/helpers/refFns.ts'
import { EXTRACTED_MARKER } from '@/extract/extractedMarker.ts'
import { FORM_MARKER } from '@/extract/formMarker.ts'
import { type SchemaForm, splitSchemaForms, type SplitSchemaFormsResult } from '@/extract/splitSchemaForms.ts'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { fromJsonPointer } from '@/types/JsonPointer.ts'
import { toRefParts, toRefPointer, toWrittenSchemaRef } from '@/helpers/refFns.ts'
import type { SkmtcDocumentInput } from '@/types/SkmtcDocument.ts'
import { type PathStep, toJsonPath } from '@/extract/toJsonPath.ts'

type Document = SkmtcDocumentInput['value']

/** One schema that the step moved into `components.schemas`. */
export type ExtractedSchema = {
  /** Its key in `components.schemas`. */
  key: string
  /** The JSON pointer of the place it was in, in the document as given. */
  pointer: string
}

/** One action of the Overlay that the step writes. */
export type ExtractionAction =
  | { target: string; update: Record<string, unknown> }
  | { target: string; copy: string }
  | { target: string; remove: true }

/** An OpenAPI Overlay 1.1 that makes the same change to the document as given. */
export type ExtractionOverlay = {
  overlay: '1.1.0'
  info: { title: string; version: string }
  actions: ExtractionAction[]
}

export type ExtractInlineSchemasArgs = {
  /** An OpenAPI 3.0, 3.1 or 3.2 document. It is not changed. */
  document: Document
}

export type ExtractInlineSchemasResult = {
  /** The document with each schema that needs a name as a component. */
  document: Document
  /** The same change as an Overlay. `undefined` when the step moved nothing. */
  overlay: ExtractionOverlay | undefined
  /** The schemas the step moved, in the order it moved them. */
  extracted: ExtractedSchema[]
  /** Each request form and response form that the step wrote as a component, by its key (`splitSchemaForms`). */
  forms: Record<string, SchemaForm>
}

type Holder = Record<string, unknown> | unknown[]

const isHolder = (value: unknown): value is Holder => isPlainObject(value) || Array.isArray(value)

type Position = {
  /** What has the schema: an object, or the list of an `oneOf`. */
  holder: Holder
  /** The steps to the schema from the root of the document. A step into a list is a number. */
  steps: PathStep[]
}

/** The position that `segments` lead to in `document`, or `undefined` when they lead nowhere. */
const toPosition = (document: unknown, segments: string[]): Position | undefined => {
  const holders = segments
    .slice(0, -1)
    .reduce<unknown[]>((path, segment) => [...path, isHolder(path.at(-1)) ? Reflect.get(path.at(-1) ?? {}, segment) : undefined], [
      document
    ])
  const holder = holders.at(-1)

  return isHolder(holder)
    ? { holder, steps: segments.map((segment, index) => (Array.isArray(holders[index]) ? Number(segment) : segment)) }
    : undefined
}

/** Arguments of {@link toActions}. */
type ToActionsArgs = {
  key: string
  source: string
  /** False when the component is in the document already. */
  isNew: boolean
  /** Why the parser makes the schema a component: the value of the marker. */
  origin: ExtractedOrigin
}

/** The actions that make the schema at `source` the component `key`, or only a `$ref` to it when the component is there. */
const toActions = ({ key, source, isNew, origin }: ToActionsArgs): ExtractionAction[] => [
  ...(isNew
    ? [
        { target: '$', update: { components: { schemas: { [key]: {} } } } },
        { target: toJsonPath(['components', 'schemas', key]), copy: source },
        { target: toJsonPath(['components', 'schemas', key]), update: { [EXTRACTED_MARKER]: origin } }
      ]
    : []),
  { target: `${source}.*`, remove: true },
  { target: source, update: { $ref: toWrittenSchemaRef(key) } }
]

/**
 * A copy of the document in which no two places have one object. A parser
 * of YAML gives one object for an alias, and the step changes each place
 * once. A document that has an object inside itself stops the step.
 */
const toPlainCopy = (document: Document): Document => {
  try {
    return JSON.parse(JSON.stringify(document))
  } catch (cause) {
    throw new Error(
      'extractInlineSchemas cannot read this document: it has an object inside itself, or a value that JSON does not have. Write a cycle as a `$ref`.',
      { cause }
    )
  }
}

/** The steps to the place that `pointer` names in `document`, as a JSONPath. */
const toPointerPath = (document: unknown, pointer: string): string | undefined => {
  const position = toPosition(document, fromJsonPointer(pointer) ?? [])

  return position === undefined ? undefined : toJsonPath(position.steps)
}

/**
 * The actions that write the request forms and the response forms into the
 * document as given: each schema that changes where it is gets its new
 * value, each form is a new component, and a component with forms that no
 * place without a side refers to is removed.
 */
const toFormActions = ({ written, split, marked }: ToFormActionsArgs): ExtractionAction[] => [
  ...split.changed.flatMap(({ pointer, value }): ExtractionAction[] => {
    const target = toPointerPath(written, pointer)

    return target === undefined || !isPlainObject(value) ? [] : [{ target: `${target}.*`, remove: true }, { target, update: value }]
  }),
  ...Object.keys(split.forms).map(key => ({
    target: '$',
    update: { components: { schemas: { [key]: structuredClone(marked.components?.schemas?.[key]) } } }
  })),
  ...split.removed.map((key): ExtractionAction => ({ target: toJsonPath(['components', 'schemas', key]), remove: true }))
]

type ToFormActionsArgs = {
  /** The document as given. */
  written: Document
  split: SplitSchemaFormsResult<Document>
  /** The result of `split`, with the marker on each form. */
  marked: Document
}

/** A `$ref` of the document that points to a moved schema or below one, and the `$ref` it gets. */
type MovedRef = { holder: Record<string, unknown>; steps: PathStep[]; $ref: string }

/**
 * `ref` with the pointer of the moved schema that it is in replaced by the
 * component. The pointer is read as the parser reads it, so `%7B` and `{`
 * are one place.
 */
const toMovedRef = (ref: string, moved: ExtractedSchema[]): string | undefined => {
  const pointer = ref.startsWith('#/') ? toRefPointer(toRefParts({ $ref: ref })) : undefined

  // The longest pointer is the nearest moved schema above the target.
  const above = moved
    .filter(({ pointer: from }) => pointer === from || pointer?.startsWith(`${from}/`))
    .toSorted((a, b) => b.pointer.length - a.pointer.length)
    .at(0)

  // A `$ref` is a URI fragment: a `%` in the steps below is escaped, as in the key.
  return above && pointer
    ? `${toWrittenSchemaRef(above.key)}${pointer.slice(above.pointer.length).replaceAll('%', '%25')}`
    : undefined
}

/** Each `$ref` at or below `value` that points to a moved schema or below one. */
const toMovedRefs = (value: unknown, steps: PathStep[], moved: ExtractedSchema[]): MovedRef[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => toMovedRefs(item, [...steps, index], moved))
  }

  if (!isPlainObject(value)) {
    return []
  }

  const $ref = typeof value.$ref === 'string' ? toMovedRef(value.$ref, moved) : undefined
  const below = Object.entries(value).flatMap(([key, item]) => toMovedRefs(item, [...steps, key], moved))

  return $ref === undefined ? below : [{ holder: value, steps, $ref }, ...below]
}

/**
 * Writes what the parser extracts into a copy of the document, and as an
 * Overlay. The parser makes each inline object, enum, union and intersection
 * a component schema (`ParseContext.extractSchema`), and gives each a key
 * (`toInlineSchemaKey`). This runs the parser, and puts each schema that it
 * extracted into `components.schemas`, with a `$ref` in its place.
 *
 * A schema that the parser made from others, as it merges an `allOf` or
 * reads the members of a union, has no position in the document. The
 * document and the Overlay do not have it, and the parser makes it a
 * component in each run. A schema with a parse error at or below it stays
 * where it is too, and so does an enum that a `*\/*` body has
 * (`ParseContext.toMovable`). So a parse of the changed document gives what
 * a parse of this one gives.
 *
 * Each schema that it moves gets the extension `x-skmtc-extracted`, with
 * the origin of the schema as its value: `'structure'` or `'root'`. The
 * parser reads it, so `OasRef.origin` is the same for those schemas in a
 * parse of the changed document.
 *
 * The parser reads a component that a request and a response share, with a
 * `readOnly` or a `writeOnly` property, as two components
 * (`splitSchemaForms`). This writes those too, first, so the result has each
 * component that a parse gives. Each form has the extension `x-skmtc-form`,
 * with the key of the component that the author wrote and the side.
 *
 * The step is the same for the same document, and a document that it has
 * read gives itself back.
 */
export const extractInlineSchemas = ({ document }: ExtractInlineSchemasArgs): ExtractInlineSchemasResult => {
  const written = toPlainCopy(document)
  const split = splitSchemaForms(written)
  const hasForms = split.document !== written
  // The two forms of a component share what is the same in both. The step changes each place once, so each gets its own objects.
  const given = hasForms ? toPlainCopy(split.document) : written

  Object.entries(split.forms).forEach(([key, form]) => Reflect.set(Object(given.components?.schemas?.[key]), FORM_MARKER, form))

  // The actions have the forms as they are now: the step changes `given` below.
  const formActions = hasForms ? toFormActions({ written, split, marked: given }) : []
  const context = new ParseContext({
    input: { type: 'oas', value: given },
    logger: new log.Logger('extractInlineSchemas', 'ERROR')
  })

  context.parse(new StackTrail(['extractInlineSchemas']))

  const schemas = { ...given.components?.schemas }
  const result: Document = { ...given, components: { ...given.components, schemas } }

  // The schemas that are the same for the parser when they are components (`ParseContext.toMovable`).
  const moved = context.toMovable()

  // A `$ref` to a moved schema, or below one, gets the place that its target moves to.
  // It changes first, where the document has it, so a moved schema has it changed.
  const refActions: ExtractionAction[] = toMovedRefs(result, [], moved).map(({ holder, steps, $ref }) => {
    Reflect.set(holder, '$ref', $ref)

    return { target: toJsonPath(steps), update: { $ref } }
  })
  const actions = [...formActions, ...refActions]
  const extracted: ExtractedSchema[] = []

  // The parser gives the positions in its own order: a schema comes after the schemas below it.
  moved.forEach(({ key, pointer, origin }) => {
    const position = toPosition(result, fromJsonPointer(pointer) ?? [])
    const last = position?.steps.at(-1)

    if (!position || last === undefined) {
      return
    }

    actions.push(...toActions({ key, source: toJsonPath(position.steps), isNew: !Object.hasOwn(schemas, key), origin }))
    extracted.push({ key, pointer })
    // The schema is what the document has at the position: it goes to the
    // components unread, with the marker that has its origin.
    Object.hasOwn(schemas, key) ||
      Reflect.set(schemas, key, { ...Object(Reflect.get(position.holder, last)), [EXTRACTED_MARKER]: origin })
    Reflect.set(position.holder, last, { $ref: toWrittenSchemaRef(key) })
  })

  if (actions.length === 0) {
    return { document: given, overlay: undefined, extracted, forms: split.forms }
  }

  return {
    document: extracted.length === 0 ? given : result,
    overlay: { overlay: '1.1.0', info: { title: 'Inline schemas as components', version: '1.0.0' }, actions },
    extracted,
    forms: split.forms
  }
}
