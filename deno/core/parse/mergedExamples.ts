/**
 * The examples of a schema that a merge makes. An `example` is an example of
 * the schema it is written on, so one rule holds wherever two schemas merge
 * ({@link withMergedExamples}):
 *
 * - Two schemas that each limit the values make a new schema. It has the
 *   examples of neither.
 * - A schema that only annotates limits nothing. The merge is then the other
 *   schema, with its examples, or with those of the annotations.
 *
 * The parse settings decide which schemas merge. A schema that stays apart
 * (`parse.intersections`) does not reach the rule, and keeps its examples.
 *
 * `example` and `examples` are read as one: where a schema has either one,
 * it replaces both.
 */

import type { OpenAPIV3 } from 'openapi-types'
import { isRef } from '@/helpers/refFns.ts'

type SchemaObject = OpenAPIV3.SchemaObject
type SchemaOrReference = SchemaObject | OpenAPIV3.ReferenceObject

const EXAMPLE_KEYWORDS = ['example', 'examples']

/** The keywords that do not limit the values of a schema. `x-*` is one too. */
const NOTE_KEYWORDS = [
  ...EXAMPLE_KEYWORDS,
  'title',
  'description',
  'externalDocs',
  'deprecated',
  'default',
  'nullable',
  'readOnly',
  'writeOnly'
]

const isExampleKeyword = (key: string): boolean => EXAMPLE_KEYWORDS.includes(key)

const pick = (schema: SchemaObject, isKept: (key: string) => boolean): SchemaObject =>
  Object.fromEntries(Object.entries(schema).filter(([key]) => isKept(key)))

const toExamples = (schema: SchemaObject): SchemaObject => pick(schema, isExampleKeyword)

const toOthers = (schema: SchemaObject): SchemaObject => pick(schema, key => !isExampleKeyword(key))

/** `schema` without its `example` and `examples`. A reference is returned as it is. */
export const withoutExamples = (schema: SchemaOrReference): SchemaOrReference => (isRef(schema) ? schema : toOthers(schema))

/** Whether `schema` has an `example` or `examples`. */
export const hasExamples = (schema: SchemaObject): boolean => Object.keys(schema).some(isExampleKeyword)

/** Whether `schema` only annotates: it allows each value. */
const isNote = (schema: SchemaObject): boolean =>
  Object.keys(schema).every(key => NOTE_KEYWORDS.includes(key) || key.startsWith('x-'))

/** Two schemas, and the merge of them. */
type WithMergedExamplesArgs = {
  first: SchemaObject
  second: SchemaObject
  merged: SchemaObject
}

/** `merged` with the examples that the merge of `first` and `second` has. */
export const withMergedExamples = ({ first, second, merged }: WithMergedExamplesArgs): SchemaObject => {
  if (!isNote(first) && !isNote(second)) {
    return toOthers(merged)
  }

  // Annotations are written for the place they are in, so their examples win. Of two sets of annotations, the later wins.
  const [schema, note] = isNote(second) ? [first, second] : [second, first]

  return { ...toOthers(merged), ...toExamples(hasExamples(note) ? note : schema) }
}

/** The examples beside an `allOf`, and the other keywords of the schema. */
type OwnExamples = {
  own: SchemaObject
  rest: SchemaObject
}

/**
 * The `example` and `examples` beside an `allOf`, which are those of the
 * merged schema, and the other keywords. They stay out of the merge: the
 * other keywords beside the `allOf` merge as a member does, and a member
 * that limits the values removes the examples of what it merges with.
 */
export const splitOwnExamples = (schema: SchemaObject): OwnExamples => ({
  own: toExamples(schema),
  rest: toOthers(schema)
})

/**
 * `schema` as it goes into each pair of the cross product that makes a union
 * of `groupType`. The examples of a schema that only annotates, and of the
 * union itself, are for the union that the cross product makes
 * ({@link withMergedExamples}), and not for each pair. A schema that limits
 * the values keeps its examples: a pair with a member that only annotates is
 * that schema, with those examples.
 */
export const toCrossProductSide = (schema: SchemaObject, groupType: 'oneOf' | 'anyOf'): SchemaObject =>
  isNote(schema) || Array.isArray(schema[groupType]) ? toOthers(schema) : schema

/**
 * A union that the merge of a nullable `allOf` gives, as a nullable union.
 * The `nullable` beside the `allOf` merges into each member of the union,
 * but the examples beside the `allOf` go on the union, and `null` is a valid
 * example only of a nullable schema.
 */
export const withPlaceNullable = (merged: SchemaOrReference, place: SchemaObject): SchemaOrReference =>
  place.nullable === true && !isRef(merged) && (Array.isArray(merged.oneOf) || Array.isArray(merged.anyOf))
    ? { ...merged, nullable: true }
    : merged
