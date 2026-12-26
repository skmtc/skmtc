/**
 * The examples of a schema that a merge makes. An `example` is an example of
 * the schema it is written on, so one rule holds wherever two schemas merge
 * ({@link withMergedExamples}):
 *
 * - Two schemas that each limit the values make a new schema. It has the
 *   examples of neither.
 * - A schema that only annotates limits nothing. The merge is then the other
 *   schema, with its examples, or with those of the annotations.
 * - A `type` that the other schema has too limits nothing more: the other
 *   schema keeps its examples.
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
  'writeOnly',
  // These say how to read or write a value, not which values are valid.
  'discriminator',
  'xml'
]

/** Whether `key` is `example` or `examples`. */
export const isExampleKeyword = (key: string): boolean => EXAMPLE_KEYWORDS.includes(key)

const pick = (schema: SchemaObject, isKept: (key: string) => boolean): SchemaObject =>
  Object.fromEntries(Object.entries(schema).filter(([key]) => isKept(key)))

const toExamples = (schema: SchemaObject): SchemaObject => pick(schema, isExampleKeyword)

const toOthers = (schema: SchemaObject): SchemaObject => pick(schema, key => !isExampleKeyword(key))

/** `schema` without its `example` and `examples`. A reference is returned as it is. */
export const withoutExamples = (schema: SchemaOrReference): SchemaOrReference => (isRef(schema) ? schema : toOthers(schema))

/** Whether `schema` has an `example` or `examples`. */
export const hasExamples = (schema: SchemaObject): boolean => Object.keys(schema).some(isExampleKeyword)

const isAnnotation = (key: string): boolean => NOTE_KEYWORDS.includes(key) || key.startsWith('x-')

/** Whether `schema` only annotates: it allows each value. */
const isNote = (schema: SchemaObject): boolean => Object.keys(schema).every(isAnnotation)

/** Whether `schema` adds nothing to `other`: beside annotations, it has at most a `type` that `other` has too. */
const addsNothing = (schema: SchemaObject, other: SchemaObject): boolean =>
  Object.keys(schema).every(key => isAnnotation(key) || (key === 'type' && schema.type === other.type))

/** Two schemas, and the merge of them. */
type WithMergedExamplesArgs = {
  first: SchemaObject
  second: SchemaObject
  merged: SchemaObject
}

/** `merged` with the examples that the merge of `first` and `second` has. */
export const withMergedExamples = ({ first, second, merged }: WithMergedExamplesArgs): SchemaObject => {
  // Annotations are written for the place they are in, so their examples come first. Of two, the later wins.
  const notes = [second, first].filter(isNote)
  // Then a schema that the other one adds nothing to: the merge allows the values that it allows.
  const unchanged = [...(addsNothing(first, second) ? [second] : []), ...(addsNothing(second, first) ? [first] : [])]
  const source = [...notes, ...unchanged].find(hasExamples)

  return { ...toOthers(merged), ...(source === undefined ? {} : toExamples(source)) }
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

/** The keywords beside a group of one member, that member, and the two as one schema. */
type WithCollapsedExamplesArgs = {
  place: SchemaObject
  member: SchemaObject
  merged: SchemaObject
}

/**
 * `merged` with the examples of a schema that is one member with keywords
 * beside it: `{ allOf: [member], ...place }`, or the same with a `oneOf` or
 * an `anyOf`. The examples in `place` are those of the result, as beside an
 * `allOf` of two or more. With none there, the other keywords of `place`
 * and the member follow the rule of a merge ({@link withMergedExamples}).
 */
export const withCollapsedExamples = ({ place, member, merged }: WithCollapsedExamplesArgs): SchemaObject => {
  const { own, rest } = splitOwnExamples(place)

  return hasExamples(own)
    ? { ...toOthers(merged), ...own }
    : withMergedExamples({ first: rest, second: member, merged })
}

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
