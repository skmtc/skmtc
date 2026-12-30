/**
 * @fileoverview A Valibot schema as the JSON Schema of what a person writes.
 *
 * The JSON Schema never refuses a value that the Valibot schema accepts. A
 * rule that JSON Schema cannot say is left out, and a run still applies it.
 *
 * @module toInputJsonSchema
 */

import {
  toJsonSchema,
  type ConversionConfig,
  type JsonSchema,
  type OverrideActionContext
} from '@valibot/to-json-schema'
import type * as v from 'valibot'

/** The flags that a JSON Schema `pattern` has too: none, or `u`. */
const PATTERN_FLAGS = new Set(['', 'u'])

/**
 * The rules whose JSON Schema `format` is stricter than the rule: `time` and
 * `date-time` need seconds and a time zone, and `uri` refuses a `{`.
 */
const STRICTER_FORMATS = new Set(['iso_time', 'iso_date_time', 'url'])

/** Whether a validator, which reads each `pattern` with the `u` flag, can read this one. */
const isUnicodePattern = (source: string): boolean => {
  try {
    new RegExp(source, 'u')
    return true
  } catch {
    return false
  }
}

/**
 * Whether the `pattern` of a `v.regex` refuses values that the run accepts,
 * or cannot be read: a flag that JSON Schema cannot say (`/…/i`), or a
 * pattern that is not valid with `u` (`\@`).
 */
const hasUnsafePattern = (action: OverrideActionContext['valibotAction']): boolean => {
  if (action.type !== 'regex' || !('requirement' in action)) return false

  const { requirement } = action

  if (!(requirement instanceof RegExp)) return false

  return !PATTERN_FLAGS.has(requirement.flags) || !isUnicodePattern(requirement.source)
}

/** Puts `schema` back as `snapshot` has it. The converter keeps the object, so it is changed in place. */
const restore = (schema: JsonSchema, snapshot: JsonSchema): void => {
  Object.keys(schema).forEach(key => Reflect.deleteProperty(schema, key))
  Object.assign(schema, structuredClone(snapshot))
}

/**
 * The `overrideAction` of one conversion. The converter calls it after each
 * action of a pipe, in order, with the JSON Schema that the pipe has made so
 * far. It takes back what must not be in the schema, because the schema must
 * never refuse a value that a run accepts:
 *
 *  - Each validation after a transformation (`v.trim`, `v.toLowerCase`,
 *    `v.transform`, ...). The rule is about the changed value, and the schema
 *    is about the value as the consumer writes it. `v.description` and
 *    `v.title` after a transformation stay.
 *  - The `pattern` of a regex that JSON Schema cannot say.
 *  - A `format` that is stricter than its rule.
 *
 * It returns nothing: the converter then keeps its own object, which this
 * function has changed, and the next call gets the same object.
 */
const toActionOverride = (): ((context: OverrideActionContext) => undefined) => {
  /** The schema of each pipe that has had a transformation, as it was after its last kept action. */
  const transformed = new WeakMap<JsonSchema, JsonSchema>()

  return ({ valibotAction, jsonSchema }) => {
    const snapshot = transformed.get(jsonSchema)

    if (snapshot !== undefined && valibotAction.kind === 'validation') {
      restore(jsonSchema, snapshot)
      return undefined
    }

    if (hasUnsafePattern(valibotAction)) {
      Reflect.deleteProperty(jsonSchema, 'pattern')
    }

    if (STRICTER_FORMATS.has(valibotAction.type)) {
      Reflect.deleteProperty(jsonSchema, 'format')
    }

    if (snapshot !== undefined || valibotAction.kind === 'transformation') {
      transformed.set(jsonSchema, structuredClone(jsonSchema))
    }

    return undefined
  }
}

/**
 * `schema` as a JSON Schema, as plain JSON: it goes through `postMessage` and
 * into a file as it is. Throws when the converter cannot read the schema,
 * such as a `v.lazy` whose getter throws.
 */
export const toInputJsonSchema = (
  schema: v.GenericSchema,
  config: Pick<ConversionConfig, 'definitions' | 'overrideSchema'> = {}
): JsonSchema => {
  const converted = toJsonSchema(schema, {
    ...config,
    errorMode: 'ignore',
    // What the consumer writes, not what the generator gets.
    typeMode: 'input',
    overrideAction: toActionOverride()
  })

  return JSON.parse(JSON.stringify(converted))
}
