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
  type OverrideActionContext,
  type OverrideSchemaContext
} from '@valibot/to-json-schema'
import type * as v from 'valibot'
import { isEntriesRecord, type ValibotSchemaShape } from '@/enrichments/valibotShape.ts'

/** The flags that a JSON Schema `pattern` has too: none, or `u`. */
const PATTERN_FLAGS = new Set(['', 'u'])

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
 * Whether the `pattern` of a rule refuses values that the run accepts, or
 * cannot be read: a flag that JSON Schema cannot say (`/…/i`, which
 * `v.hexadecimal` has too), or a pattern that is not valid with `u` (`\@`).
 */
const hasUnsafePattern = (action: OverrideActionContext['valibotAction']): boolean => {
  if (!('requirement' in action)) return false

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
 * action of a pipe, in order, with the JSON Schema so far. It takes back an
 * unsafe `pattern`, each `format`, which every editor reads in its own way,
 * and each validation after a transformation (`v.trim`, `v.transform`, ...):
 * that rule is about the changed value, not the value as written.
 *
 * It returns nothing, so the converter goes on with the object that this
 * function changed in place.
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

    Reflect.deleteProperty(jsonSchema, 'format')

    if (snapshot !== undefined || valibotAction.kind === 'transformation') {
      transformed.set(jsonSchema, structuredClone(jsonSchema))
    }

    return undefined
  }
}

/**
 * Changes, in place, two things that the converter makes stricter than a run:
 *
 *  - `oneOf` for a `v.variant`: a run takes the first option that fits.
 *  - `required` for a key with a `v.fallback`: a run fills it in.
 */
const loosenSchema = ({ valibotSchema, jsonSchema }: OverrideSchemaContext): void => {
  const { entries }: ValibotSchemaShape = valibotSchema

  if (jsonSchema.oneOf !== undefined) {
    jsonSchema.anyOf = jsonSchema.oneOf
    delete jsonSchema.oneOf
  }

  if (jsonSchema.required !== undefined && isEntriesRecord(entries)) {
    jsonSchema.required = jsonSchema.required.filter(key => !('fallback' in entries[key]))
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
    overrideAction: toActionOverride(),
    overrideSchema: context => {
      loosenSchema(context)

      return config.overrideSchema?.(context)
    }
  })

  return JSON.parse(JSON.stringify(converted))
}
