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
import * as v from 'valibot'
import { isEntriesRecord, isSchemaList, type ValibotSchemaShape } from '@/enrichments/valibotShape.ts'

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

/**
 * Changes, in place, three things that the converter makes stricter than a run:
 *
 *  - `oneOf` for a `v.variant`: a run takes the first option that fits.
 *  - `required` for a key with a `v.fallback`: a run fills it in.
 *  - `minItems` of a tuple: a run accepts one without its last optional items.
 */
const loosenSchema = ({ valibotSchema, jsonSchema }: OverrideSchemaContext): void => {
  const { entries, items }: ValibotSchemaShape = valibotSchema

  if (jsonSchema.oneOf !== undefined) {
    jsonSchema.anyOf = jsonSchema.oneOf
    delete jsonSchema.oneOf
  }

  if (jsonSchema.required !== undefined && isEntriesRecord(entries)) {
    jsonSchema.required = jsonSchema.required.filter(key => !('fallback' in entries[key]))
  }

  if (isSchemaList(items)) {
    jsonSchema.minItems = items.findLastIndex(item => !v.is(item, undefined)) + 1
  }
}

/** What a `v.description`, `v.title` or `v.metadata` can add. Another key of `v.metadata` can be a JSON Schema keyword. */
const toMetadata = ({ title, description, examples }: JsonSchema): JsonSchema => ({
  ...(title === undefined ? {} : { title }),
  ...(description === undefined ? {} : { description }),
  ...(examples === undefined ? {} : { examples })
})

/**
 * The two overrides of one conversion. The converter calls `overrideSchema`
 * after each schema, and `overrideAction` after each action of a pipe, in
 * order. Both change the JSON Schema in place, which the converter goes on with.
 *
 * An action keeps what it added only when the rule reads the value as it is
 * written. So these are taken back:
 *
 *  - a rule after a transformation (`v.trim`, `v.transform`, ...)
 *  - a rule on a schema with no `type`, such as a union: an option can have a
 *    transformation of its own
 *  - a rule on the keys of an object: a run drops unknown keys and adds defaults
 *    before it counts them
 *  - an unsafe `pattern`, and each `format`: every editor reads one in its own way
 */
const toOverrides = (
  overrideSchema: ConversionConfig['overrideSchema']
): Pick<ConversionConfig, 'overrideAction' | 'overrideSchema'> => {
  /** Each JSON Schema as it was before the next action. */
  const kept = new WeakMap<JsonSchema, JsonSchema>()
  const transformed = new WeakSet<JsonSchema>()

  const toKept = ({ valibotAction, jsonSchema }: OverrideActionContext): JsonSchema => {
    const before = kept.get(jsonSchema) ?? {}

    if (valibotAction.kind === 'metadata') return { ...before, ...toMetadata(jsonSchema) }

    const isRuleOfInput =
      valibotAction.kind === 'validation' &&
      before.type !== undefined &&
      before.type !== 'object' &&
      !transformed.has(jsonSchema) &&
      !hasUnsafePattern(valibotAction)

    if (!isRuleOfInput) return before

    const { format: _format, ...rules } = jsonSchema

    return rules
  }

  return {
    overrideAction: context => {
      const { valibotAction, jsonSchema } = context
      const next = toKept(context)

      Object.keys(jsonSchema).forEach(key => Reflect.deleteProperty(jsonSchema, key))
      Object.assign(jsonSchema, next)
      kept.set(jsonSchema, next)

      if (valibotAction.kind === 'transformation') transformed.add(jsonSchema)

      return undefined
    },
    overrideSchema: context => {
      loosenSchema(context)
      kept.set(context.jsonSchema, { ...context.jsonSchema })

      return overrideSchema?.(context)
    }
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
    ...toOverrides(config.overrideSchema)
  })

  return JSON.parse(JSON.stringify(converted))
}
