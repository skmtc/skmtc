// Types only: the module with the wasm build is loaded in `convertDocument`.
import type { ConvertNote, OpenApiVersion } from '@/lib/convert-wasm.ts'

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
   * The document in the version `to`, as JSON, with each number as the
   * document has it. The module reads a YAML document as YAML 1.2
   * (`skmtc-overlays/src/yaml.rs`), so `.inf` and `.nan` are `null`.
   */
  json: string
  /**
   * The document as a value, when `JSON.parse(json)` does not give all of
   * it: with an `ExactNumber` for each number that a double does not hold
   * as written, such as `9223372036854775807` and `1.0`. `undefined` for
   * every other document: `json` then says all of it.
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

  const converted = convertText({ document, to, indent })

  if ('error' in converted) {
    throw new ConvertError(`could not convert the document: ${converted.error}`)
  }

  // The module writes each number as it was written. `JSON.parse` would not
  // keep a number that a double does not hold, so it is an `ExactNumber`.
  const exact = parseExactJson(converted.json)
  return {
    json: converted.json,
    typed: hasExactNumber(exact) ? exact : undefined,
    from: converted.from,
    to: converted.to,
    notes: converted.notes
  }
}
