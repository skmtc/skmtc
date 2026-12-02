import { stringToSchema } from '@skmtc/convert'

/**
 * How an OpenAPI document goes to a wasm module of the CLI and comes back.
 * `lib/overlay-headless.ts` and `lib/convert-headless.ts` use it, so the
 * two read a YAML document in the same way.
 */

// A YAML document can have values that JSON has no text for: a date
// (`2017-07-21` with no quotes is a `Date`), `.inf` and `.nan`. A run with no
// module gives them to generation as they are. So they go through the
// module as strings with a mark, and `fromModuleJson` makes the values
// again. The mark starts with U+0000, which no text of a document starts with.
const MARK = '\u0000skmtc-overlays:'
const DATE_MARK = `${MARK}date:`
const NUMBER_MARK = `${MARK}number:`

/** `MARK` as `JSON.stringify` writes it. */
const MARK_IN_JSON = JSON.stringify(MARK).slice(1, -1)

/** For `JSON.stringify`: a mark in the place of a date, of `Infinity` and of `NaN`. */
function toMarked(this: unknown, key: string, value: unknown): unknown {
  // `value` is the ISO text of a `Date` already. The object has the `Date`.
  const raw: unknown = typeof this === 'object' && this !== null ? Reflect.get(this, key) : value

  if (raw instanceof Date) {
    return `${DATE_MARK}${raw.getTime()}`
  }

  if (typeof value === 'number' && !Number.isFinite(value)) {
    return `${NUMBER_MARK}${value}`
  }

  return value
}

/** For `JSON.parse`: the value in the place of its mark. */
const fromMarked = (_key: string, value: unknown): unknown => {
  if (typeof value !== 'string' || !value.startsWith(MARK)) {
    return value
  }

  if (value.startsWith(DATE_MARK)) {
    return new Date(Number(value.slice(DATE_MARK.length)))
  }

  return value.startsWith(NUMBER_MARK) ? Number(value.slice(NUMBER_MARK.length)) : value
}

export type ModuleDocument = {
  /** The JSON that the module reads. */
  text: string
  /** Whether a value of the document is in `text` as a mark. */
  marked: boolean
}

/**
 * The document as a module gets it. JSON goes as it is. YAML is read here
 * with `stringToSchema`, the parser of a run with no module, and goes as
 * JSON. Throws what that parser throws for YAML that it cannot read.
 *
 * The modules can read YAML, but their reader is the one of the linter, and
 * two YAML parsers do not agree on every document: on a key that a merge key
 * also brings, on a date, on `0o17`. With the YAML read there, a module
 * would change values of the schema that it has no reason to change.
 */
export const toModuleDocument = (document: string): ModuleDocument => {
  if (document.trimStart().startsWith('{')) {
    return { text: document, marked: false }
  }

  const text = JSON.stringify(stringToSchema(document), toMarked)

  return { text, marked: text.includes(MARK_IN_JSON) }
}

type FromModuleJsonArgs = {
  /** The JSON that the module wrote. */
  json: string
  /** `marked` of the document that the module got. */
  marked: boolean
  /** The spaces for each level of the JSON. 0 for one line. */
  indent: number
}

export type FromModuleJson = {
  /**
   * The document as JSON. A date of a YAML document is its ISO text here,
   * and `.inf` and `.nan` are `null`, as in `JSON.stringify`.
   */
  json: string
  /**
   * The document as a value, with its dates as `Date` and with `Infinity`
   * and `NaN`, when it is a YAML document that has one of them. `undefined`
   * for every other document: `json` then says all of it.
   */
  typed: unknown
}

/** The document that a module wrote, with each mark a value again. */
export const fromModuleJson = ({ json, marked, indent }: FromModuleJsonArgs): FromModuleJson => {
  if (!marked) {
    return { json, typed: undefined }
  }

  const typed: unknown = JSON.parse(json, fromMarked)

  return { json: JSON.stringify(typed, null, indent), typed }
}
