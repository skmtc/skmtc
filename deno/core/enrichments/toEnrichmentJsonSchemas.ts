/**
 * @fileoverview The JSON Schemas of a generator's enrichments.
 *
 * A generator declares its enrichments as a Valibot schema, the umbrella
 * `v.object({ subject, generator, stack })` that `toEnrichmentSchema`
 * returns. This module converts each scope of that umbrella to a JSON
 * Schema, as plain JSON. The worker makes them in its `DESCRIBE` pass, where
 * the Valibot schemas are, and the host joins them with the supported
 * subjects into the schema of a project's `skmtc.config.json` (see
 * `toConfigJsonSchema`).
 *
 * The enrichment descriptor (`toEnrichmentDescriptor`) is made from the same
 * Valibot schema, for forms. It keeps less: a `v.strictObject` or a rule
 * such as `v.regex` is not in it. A JSON Schema keeps them.
 *
 * @module toEnrichmentJsonSchemas
 */

import {
  toJsonSchema,
  type JsonSchema,
  type OverrideActionContext
} from '@valibot/to-json-schema'
import type * as v from 'valibot'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { isJsonValue, type JsonValue } from '@/types/JsonValue.ts'
import { isEntriesRecord, isValibotSchema, unwrap } from '@/enrichments/valibotShape.ts'
import {
  isOmittedMember,
  toSubjectType,
  type EnrichmentSource,
  type SubjectType
} from '@/enrichments/toEnrichmentDescriptor.ts'

/** A JSON Schema, as plain JSON: it goes through `postMessage` and into a file as it is. */
export type JsonSchemaNode = { [key: string]: JsonValue }

/**
 * The JSON Schema of each enrichment scope that a generator declares. A
 * scope that the generator declares as `v.undefined()`, or not at all, is
 * absent.
 */
export type EnrichmentScopeSchemas = {
  /** The leaf of one variant of one subject, at `enrichments[id][subject][variant]`. */
  subject?: JsonSchemaNode
  /** The leaf at `enrichments[id]._generator`. */
  generator?: JsonSchemaNode
  /** The part of the leaf at `enrichments._stack` that this generator reads. */
  stack?: JsonSchemaNode
}

/** The enrichments of one generator as JSON Schemas, with what says where they go in a config. */
export type EnrichmentJsonSchemas = {
  generator: string
  subjectType: SubjectType
  /** Whether the entry supports variants (`supportsVariant: () => true`). */
  supportsVariant: boolean
  scopes: EnrichmentScopeSchemas
}

/** The names of the three enrichment scopes, as the keys of the umbrella schema. */
type EnrichmentScope = keyof EnrichmentScopeSchemas

const enrichmentScopes: EnrichmentScope[] = ['subject', 'generator', 'stack']

/** The Valibot types of an object with named members. */
const objectTypes = new Set(['object', 'strict_object', 'loose_object'])

export const isJsonSchemaNode = (value: unknown): value is JsonSchemaNode =>
  isPlainObject(value) && isJsonValue(value)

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
 * One Valibot schema as a JSON Schema, without the `$schema` keyword that
 * names the dialect: the schema of the config has it once, at its root.
 *
 * A rule that JSON Schema cannot say is left out (see `toActionOverride`),
 * and the run still applies it. A schema that cannot be converted at all
 * becomes `{}`, which takes any value: the editor then says nothing about
 * the scope, and a generator with an unusual schema does not stop the
 * others.
 */
export const toJsonSchemaNode = (schema: v.GenericSchema): JsonSchemaNode => {
  try {
    const { $schema: _dialect, ...node } = toJsonSchema(schema, {
      errorMode: 'ignore',
      // What the consumer writes, not what the generator gets.
      typeMode: 'input',
      overrideAction: toActionOverride()
    })
    // Through JSON, so that an `undefined` member is gone and the value is plain.
    const plain: unknown = JSON.parse(JSON.stringify(node))

    return isJsonSchemaNode(plain) ? plain : {}
  } catch {
    return {}
  }
}

/** A scope that takes any value: the editor says nothing about it. */
const anyScopes = (): EnrichmentScopeSchemas => ({ subject: {}, generator: {}, stack: {} })

const toScopeSchemas = (schema: v.GenericSchema | undefined): EnrichmentScopeSchemas => {
  if (!isValibotSchema(schema)) return {}

  const { inner } = unwrap(schema)
  const { entries } = inner

  // A generator that declares no enrichments at all.
  if (inner.type === 'undefined') return {}

  // An umbrella that is not a plain object (`v.intersect`, `v.objectWithRest`,
  // `v.lazy`) has scopes that cannot be read here. A run reads them, so each
  // takes any value: "cannot read" must not become "takes nothing".
  if (!objectTypes.has(inner.type) || !isEntriesRecord(entries)) return anyScopes()

  return Object.fromEntries(
    enrichmentScopes
      .filter(scope => entries[scope] !== undefined && !isOmittedMember(entries[scope]))
      .map(scope => [scope, toJsonSchemaNode(entries[scope])])
  )
}

/**
 * The enrichments of a generator entry as JSON Schemas, one for each scope
 * that the entry declares. An entry with no `toEnrichmentSchema`, or with
 * the empty umbrella, has no scopes.
 */
export const toEnrichmentJsonSchemas = (entry: EnrichmentSource): EnrichmentJsonSchemas => ({
  generator: entry.id,
  subjectType: toSubjectType(entry.type),
  supportsVariant: entry.supportsVariant(),
  scopes: toScopeSchemas(entry.toEnrichmentSchema?.())
})
