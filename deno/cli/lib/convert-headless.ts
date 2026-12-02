// Types only: the module with the wasm build is loaded in `convertDocument`.
import type { ConvertNote, OpenApiVersion } from '@/lib/convert-wasm.ts'
import { fromModuleJson, toModuleDocument } from '@/lib/module-document.ts'
import type { FromModuleJson, ModuleDocument } from '@/lib/module-document.ts'

/**
 * Conversion without flags and printing: takes an OpenAPI document from one
 * version of OpenAPI to another. `skmtc convert` uses it.
 */

/** Why the document was not converted. */
export class ConvertError extends Error {}

/** The versions that a document can have, and can be converted to. */
export const OPENAPI_VERSIONS = ['2.0', '3.0', '3.1', '3.2'] as const

export type { ConvertNote, OpenApiVersion }

export type ConvertedDocument = {
  /**
   * The document in the version `to`, as JSON. A date of a YAML document is
   * its ISO text here, and `.inf` and `.nan` are `null`, as in
   * `JSON.stringify`.
   */
  json: string
  /**
   * The document as a value, when `JSON.parse(json)` does not give all of
   * it: with the dates of a YAML document as `Date`, with `Infinity` and
   * `NaN`, and with an `ExactNumber` for each number that a double does not
   * hold as written, such as `9223372036854775807` and `1.0`. `undefined`
   * for every other document: `json` then says all of it.
   */
  typed: unknown
  /** The version that the document had. */
  from: OpenApiVersion
  to: OpenApiVersion
  /**
   * What the conversion did that the reader must know, in the order of the
   * steps. A note of level `warning` is for something that was lost.
   */
  notes: ConvertNote[]
}

/**
 * The version for what a user wrote: `3.1`, a full version such as `3.0.3`,
 * and `2` and `3` for 2.0 and 3.0. `undefined` for every other text.
 */
export const toOpenApiVersion = (text: string): OpenApiVersion | undefined => {
  const [major, minor = '0', ...rest] = text.trim().split('.')

  // `3.0.3` and no more parts than that, each part a number.
  if (rest.length > 1 || ![major, minor, ...rest].every(part => /^\d+$/.test(part))) {
    return undefined
  }

  return OPENAPI_VERSIONS.find(version => version === `${major}.${minor}`)
}

/**
 * A number of the document as the text it was written with, when a double
 * does not hold it as written: `9223372036854775807` becomes
 * `9223372036854775808` as a JS number, and `1.0` becomes `1`.
 */
export class ExactNumber {
  /** The number as JSON text, such as `9223372036854775807` or `1.0`. */
  readonly text: string

  constructor(text: string) {
    this.text = text
  }
}

type SourceReviver = (key: string, value: unknown, context: { source?: string }) => unknown

/** The parts of `JSON` that read and write the text of a number. */
type ExactJsonApi = {
  parse: (text: string, reviver: SourceReviver) => unknown
  rawJSON: (text: string) => unknown
}

const hasExactJsonApi = (json: object): json is ExactJsonApi =>
  typeof Reflect.get(json, 'rawJSON') === 'function' && typeof Reflect.get(json, 'parse') === 'function'

/** `JSON`, with the types of `JSON.rawJSON` and of the source that `JSON.parse` gives a reviver. */
const toExactJsonApi = (): ExactJsonApi => {
  const json: object = JSON

  if (!hasExactJsonApi(json)) {
    throw new ConvertError('could not convert the document: this runtime has no JSON.rawJSON')
  }

  return json
}

/** The JSON text of a number. */
const JSON_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/

/**
 * An `ExactNumber` for `text` when the number `value` does not give that
 * text, and `value` for every other text.
 */
const toExactNumber = (value: number, text: string): number | ExactNumber =>
  JSON_NUMBER.test(text) && Number(text) === value && JSON.stringify(value) !== text ? new ExactNumber(text) : value

/**
 * JSON as a value, with an `ExactNumber` for each number that a double does
 * not hold as written.
 */
export const parseExactJson = (json: string): unknown =>
  toExactJsonApi().parse(json, (_key, value, { source }) =>
    typeof value === 'number' && source !== undefined ? toExactNumber(value, source) : value
  )

/** Whether `value` has an `ExactNumber` in it. */
const hasExactNumber = (value: unknown): boolean => {
  if (value instanceof ExactNumber) {
    return true
  }

  if (Array.isArray(value)) {
    return value.some(hasExactNumber)
  }

  return isPlainObject(value) && Object.values(value).some(hasExactNumber)
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)

/** `value` as JSON, with each `ExactNumber` as its text. */
const stringifyExact = (value: unknown, indent: number): string => {
  const { rawJSON } = toExactJsonApi()

  return JSON.stringify(value, (_key, item: unknown) => (item instanceof ExactNumber ? rawJSON(item.text) : item), indent)
}

/**
 * `typed`, with the `ExactNumber` of `exact` in each place where `exact` has
 * one. The two are the same document: `exact` read from the JSON text, and
 * `typed` with the values that JSON has no text for.
 */
const withExactNumbers = (typed: unknown, exact: unknown): unknown => {
  if (exact instanceof ExactNumber) {
    return exact
  }

  if (Array.isArray(typed) && Array.isArray(exact)) {
    return typed.map((item, index) => withExactNumbers(item, exact[index]))
  }

  if (isPlainObject(typed) && isPlainObject(exact)) {
    return Object.fromEntries(Object.entries(typed).map(([key, item]) => [key, withExactNumbers(item, exact[key])]))
  }

  return typed
}

/**
 * The keys of a failsafe mapping, with the keys of its merge key `<<` in
 * it, as the YAML parser gives them: a key of the mapping comes before a
 * merged key, and an earlier source of `<<` before a later one.
 */
const withMergedKeys = (failsafe: Record<string, unknown>): Record<string, unknown> => {
  const merge = failsafe['<<']

  if (merge === undefined) {
    return failsafe
  }

  const sources = (Array.isArray(merge) ? merge : [merge]).filter(isPlainObject).map(withMergedKeys)
  const { '<<': _merge, ...own } = failsafe

  return [...sources.toReversed(), own].reduce<Record<string, unknown>>(
    (keys, source) => ({ ...keys, ...source }),
    {}
  )
}

/**
 * `loose`, with an `ExactNumber` for each number that `failsafe` has as
 * other text. `loose` is the document as the YAML parser reads it, and
 * `failsafe` is the same document with each value as a string. Where the
 * two do not have the same shape, `loose` stays.
 */
const withYamlNumbers = (loose: unknown, failsafe: unknown): unknown => {
  if (typeof loose === 'number' && typeof failsafe === 'string') {
    // YAML lets a number have `_` in it and start with `+`. JSON does not.
    return toExactNumber(loose, failsafe.replaceAll('_', '').replace(/^\+/, ''))
  }

  if (Array.isArray(loose) && Array.isArray(failsafe) && loose.length === failsafe.length) {
    return loose.map((item, index) => withYamlNumbers(item, failsafe[index]))
  }

  if (isPlainObject(loose) && isPlainObject(failsafe)) {
    // A key that is `<<` in `loose` too was written as a string, not as a merge key.
    const keys = Object.hasOwn(loose, '<<') ? failsafe : withMergedKeys(failsafe)

    return Object.fromEntries(
      Object.entries(loose).map(([key, item]) => [
        key,
        Object.hasOwn(keys, key) ? withYamlNumbers(item, keys[key]) : item
      ])
    )
  }

  return loose
}

/** A tag of the YAML schemas, such as `!!float`, with the space or line break after it. */
const YAML_TAG = /(^|[\s[{,:?-])!![a-z]+(?=\s)/g

/**
 * The JSON of a YAML document, with each number as it was written. The YAML
 * parser reads a number as a double, so `text` has `9223372036854776000`
 * for `9223372036854775807`. A second read with each value as a string
 * gives the text of each number. That read knows no tag such as `!!float`,
 * so it reads the document again with no such tags. A document that it
 * still cannot take keeps `text`.
 */
const withYamlNumberText = async (document: string, text: string): Promise<string> => {
  const { parse } = await import('@std/yaml/parse')

  const toFailsafe = (source: string): unknown => {
    try {
      return parse(source, { schema: 'failsafe' })
    } catch {
      return undefined
    }
  }

  // A tag removed from a string changes only that string, and only the
  // text of a number goes into the result.
  const failsafe = toFailsafe(document) ?? toFailsafe(document.replaceAll(YAML_TAG, '$1'))

  if (failsafe === undefined) {
    return text
  }

  const exact = withYamlNumbers(JSON.parse(text), failsafe)

  return hasExactNumber(exact) ? stringifyExact(exact, 0) : text
}

/** `toModuleDocument`, with a `ConvertError` for YAML that cannot be read. */
const toConvertDocument = async (document: string): Promise<ModuleDocument> => {
  const moduleDocument = (() => {
    try {
      return toModuleDocument(document)
    } catch (error) {
      throw new ConvertError(
        `could not convert the document: it cannot be read: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  })()

  // JSON goes to the module as it is, with each number as it was written.
  if (document.trimStart().startsWith('{')) {
    return moduleDocument
  }

  return { ...moduleDocument, text: await withYamlNumberText(document, moduleDocument.text) }
}

type ConvertDocumentArgs = {
  /** The OpenAPI document: JSON or YAML. */
  document: string
  /** The version to convert to. */
  to: OpenApiVersion
  /** The spaces for each level of the JSON. 0, the default, for one line. */
  indent?: number
}

/**
 * Converts the document to the version `to`. A document that has that
 * version already comes back with no change. Throws a `ConvertError` for a
 * document with a syntax error, and for one that does not say which version
 * it has.
 */
export const convertDocument = async ({
  document,
  to,
  indent = 0
}: ConvertDocumentArgs): Promise<ConvertedDocument> => {
  // Here, not at the top of the file: only a conversion loads the wasm module.
  const { convertText } = await import('@/lib/convert-wasm.ts')

  const { text, marked } = await toConvertDocument(document)

  const converted = convertText({ document: text, to, indent })

  if ('error' in converted) {
    throw new ConvertError(`could not convert the document: ${converted.error}`)
  }

  // The module writes each number as it was written. `JSON.parse` would not
  // keep a number that a double does not hold, so it is an `ExactNumber`.
  const exact = parseExactJson(converted.json)
  const hasExact = hasExactNumber(exact)

  const { json, typed } = ((): FromModuleJson => {
    if (!marked) {
      return { json: converted.json, typed: hasExact ? exact : undefined }
    }

    const fromModule = fromModuleJson({ json: converted.json, marked, indent })

    if (!hasExact) {
      return fromModule
    }

    const merged = withExactNumbers(fromModule.typed, exact)

    return { json: stringifyExact(merged, indent), typed: merged }
  })()

  return {
    json,
    typed,
    from: converted.from,
    to: converted.to,
    notes: converted.notes
  }
}
