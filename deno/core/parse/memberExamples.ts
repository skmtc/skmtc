/**
 * The examples of an `allOf` of two or more members. An `example` is an
 * example of the schema it is written on. So the merged schema has:
 *
 * - the examples of the place: those beside the `allOf`, and those of an
 *   inline member with no shape of its own ({@link splitOwnExamples});
 * - or the examples of a member that the merge does not change
 *   ({@link withMemberExamples}).
 */

import type { OpenAPIV3 } from 'openapi-types'
import { isRef } from '@/helpers/refFns.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { isSameSchema } from '@/parse/sameSchema.ts'

type SchemaObject = OpenAPIV3.SchemaObject
type SchemaOrReference = SchemaObject | OpenAPIV3.ReferenceObject

const EXAMPLE_KEYWORDS = ['example', 'examples']

/** The keywords that remove no value from those a schema allows. `x-*` is one too. */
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

const isNoteKeyword = (key: string): boolean => NOTE_KEYWORDS.includes(key) || key.startsWith('x-')

const pick = (schema: SchemaObject, isKept: (key: string) => boolean): SchemaObject =>
  Object.fromEntries(Object.entries(schema).filter(([key]) => isKept(key)))

const withoutExamples = (schema: SchemaObject): SchemaObject => pick(schema, key => !isExampleKeyword(key))

const hasExamples = (schema: SchemaObject): boolean => Object.keys(schema).some(isExampleKeyword)

/** Whether `schema` only annotates: it allows each value, so it is no schema of its own in a merge. */
const isNote = (schema: SchemaOrReference): schema is SchemaObject =>
  !isRef(schema) && isPlainObject(schema) && Object.keys(schema).every(isNoteKeyword)

/** The keywords that give a schema a shape of its own: its values, or what is inside them. */
const SHAPE_KEYWORDS = [
  'properties',
  'patternProperties',
  'additionalProperties',
  'items',
  'prefixItems',
  'enum',
  'const',
  'allOf',
  'oneOf',
  'anyOf',
  'not'
]

/**
 * Whether an inline member of an `allOf` describes the place: it annotates,
 * or limits what the other members give (`type`, `required`, `minLength`),
 * and has no shape of its own
 * (`allOf: [{ $ref }, { type: 'object', required: ['id'], example }]`). Its
 * examples are written for the merged schema: no other schema has them.
 */
const describesPlace = (member: SchemaOrReference): member is SchemaObject =>
  !isRef(member) && isPlainObject(member) && !SHAPE_KEYWORDS.some(key => key in member)

/** Whether the `allOf` of `schema` merges members. An `allOf` of one member is that member, with its examples. */
export const isComposed = (schema: SchemaObject): boolean => Array.isArray(schema.allOf) && schema.allOf.length > 1

/** A schema with an `allOf`, and how the parser of its OpenAPI version reads `example` and `examples`. */
type SplitOwnExamplesArgs = {
  schema: SchemaObject
  normalize: (schema: SchemaObject) => SchemaObject
}

/** The examples of the place of an `allOf`, and the schema without them. */
type OwnExamples = {
  own: SchemaObject
  rest: SchemaObject
}

/**
 * The examples of the place of an `allOf` of two or more members, which are
 * those of the merged schema: the examples beside the `allOf`, and before
 * them those of a member that describes the place
 * (`allOf: [{ $ref }, { description, example }]`). They stay out of the merge,
 * so a `oneOf` in a member does not get them on each of its members. Each
 * is read as its version reads it (`normalize`), so an `examples` array also
 * replaces the `example` of an earlier one. For an `allOf` of one member
 * nothing is split off.
 */
export const splitOwnExamples = ({ schema, normalize }: SplitOwnExamplesArgs): OwnExamples => {
  if (!isComposed(schema) || !Array.isArray(schema.allOf)) {
    return { own: {}, rest: schema }
  }

  const toExamples = (written: SchemaObject): SchemaObject => pick(normalize(pick(written, isExampleKeyword)), isExampleKeyword)

  return {
    own: Object.assign({}, ...[...schema.allOf.filter(describesPlace), schema].map(toExamples)),
    rest: {
      ...withoutExamples(schema),
      allOf: schema.allOf.map(member => (describesPlace(member) ? withoutExamples(member) : member))
    }
  }
}

/** The part of the merge settings that says which examples a merged schema has. */
type MemberSystem = {
  memberExamples?: 'unchanged'
}

/** Two schemas, and the merge of them. */
type WithMemberExamplesArgs = {
  first: SchemaObject
  second: SchemaObject
  merged: SchemaObject
  system: MemberSystem
}

/**
 * `merged` with the examples that are still its own. Under `memberExamples`,
 * where each of the two schemas limits the values, it has the examples of a
 * schema only when the merge is that schema: the other one changed nothing
 * but annotations. A schema that only annotates changes nothing, so `merged`
 * is returned as the merge wrote it, the later schema winning.
 */
export const withMemberExamples = ({ first, second, merged, system }: WithMemberExamplesArgs): SchemaObject => {
  const hasNone = !hasExamples(first) && !hasExamples(second)

  if (system.memberExamples !== 'unchanged' || hasNone || isNote(first) || isNote(second)) {
    return merged
  }

  const toShape = (schema: SchemaObject): SchemaObject => pick(schema, key => !isNoteKeyword(key))
  const shape = toShape(merged)
  const [kept, other] = [first, second].filter(schema => isSameSchema(toShape(schema), shape))

  if (kept !== undefined && other !== undefined) {
    return merged
  }

  return { ...withoutExamples(merged), ...(kept === undefined ? {} : pick(kept, isExampleKeyword)) }
}

/**
 * A union that the merge of a nullable `allOf` gives, as a nullable union. The
 * `nullable` beside the `allOf` merges into each member of the union, but the
 * examples of the place go on the union, and `null` is a valid example only
 * of a nullable schema.
 */
export const withPlaceNullable = (merged: SchemaOrReference, place: SchemaObject): SchemaOrReference =>
  place.nullable === true && !isRef(merged) && (Array.isArray(merged.oneOf) || Array.isArray(merged.anyOf))
    ? { ...merged, nullable: true }
    : merged
