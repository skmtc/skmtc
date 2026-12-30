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
  typeof value === 'object' && value !== null && !Array.isArray(value) && isJsonValue(value)

/** The flags that a JSON Schema `pattern` has too: none, or `u`. */
const PATTERN_FLAGS = new Set(['', 'u'])

/**
 * A `v.regex` whose flags JSON Schema cannot say (`/…/i`) gives a `pattern`
 * that refuses values the run accepts. The rule is left out, like a
 * `v.check`: the schema must never refuse what a run takes.
 */
const withoutFlaggedPattern = ({
  valibotAction,
  jsonSchema
}: OverrideActionContext): JsonSchema | undefined => {
  if (valibotAction.type !== 'regex' || !('requirement' in valibotAction)) return undefined

  const { requirement } = valibotAction

  if (!(requirement instanceof RegExp) || PATTERN_FLAGS.has(requirement.flags)) return undefined

  const { pattern: _pattern, ...rest } = jsonSchema

  return rest
}

/**
 * One Valibot schema as a JSON Schema, without the `$schema` keyword that
 * names the dialect: the schema of the config has it once, at its root.
 *
 * A rule that JSON Schema cannot say (`v.check`, a transform) is left out,
 * and the run still applies it. A schema that cannot be converted at all
 * becomes `{}`, which takes any value: the editor then says nothing about
 * the scope, and a generator with an unusual schema does not stop the
 * others.
 */
export const toJsonSchemaNode = (schema: v.GenericSchema): JsonSchemaNode => {
  try {
    const { $schema: _dialect, ...node } = toJsonSchema(schema, {
      errorMode: 'ignore',
      // What the consumer writes, not what the generator gets: the rules of
      // a pipe after a transform apply to the changed value, and are left out.
      typeMode: 'input',
      overrideAction: withoutFlaggedPattern
    })
    // Through JSON, so that an `undefined` member is gone and the value is plain.
    const plain: unknown = JSON.parse(JSON.stringify(node))

    return isJsonSchemaNode(plain) ? plain : {}
  } catch {
    return {}
  }
}

const toScopeSchemas = (schema: v.GenericSchema | undefined): EnrichmentScopeSchemas => {
  if (!isValibotSchema(schema)) return {}

  const { inner } = unwrap(schema)
  const { entries } = inner

  if (!objectTypes.has(inner.type) || !isEntriesRecord(entries)) return {}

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
