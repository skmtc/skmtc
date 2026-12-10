/**
 * The raw form of an intersection inside a merge: an `allOf` of kept refs
 * (`KeptRefs`) and at most one other schema, which the other members merged
 * into, with only `OWN_KEYWORDS` beside it.
 */

import type { OpenAPIV3 } from 'openapi-types'
import type { KeptRefs } from '@/parse/keptRefs.ts'
import { isRef, toRefParts, toRefPointer } from '@/helpers/refFns.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import { hasNullMember } from '@/parse/anyOfSystem.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { toMemberList, toPlacedMembers } from '@/parse/unionMemberSteps.ts'
import { isNullOnly } from '@/parse/v3-0/_merge-all-of/nullable-merge.ts'

type SchemaObject = OpenAPIV3.SchemaObject
type ReferenceObject = OpenAPIV3.ReferenceObject
type SchemaOrReference = SchemaObject | ReferenceObject

/** The keywords whose values are examples of the schema that has them, and not of an `allOf` with that schema as a member. */
const EXAMPLE_KEYWORDS = ['example', 'examples']

/** The keywords of a wrapper that stay beside its `allOf` when the merge keeps a ref. `x-*` is one too. */
const OWN_KEYWORDS = ['title', 'description', 'externalDocs', ...EXAMPLE_KEYWORDS]

/** The keywords that say how the whole value is used. They merge as any keyword, and then are the intersection's own. */
const SITE_KEYWORDS = ['nullable', 'readOnly', 'writeOnly', 'deprecated', 'default']

const isExampleKeyword = (key: string): boolean => EXAMPLE_KEYWORDS.includes(key)

const isOwnKeyword = (key: string): boolean => OWN_KEYWORDS.includes(key) || key.startsWith('x-')

type Split = { own: SchemaObject; rest: SchemaObject }

const split = (schema: SchemaObject, isOwn: (key: string) => boolean): Split => {
  const entries = Object.entries(schema)

  return {
    own: Object.fromEntries(entries.filter(([key]) => isOwn(key))),
    rest: Object.fromEntries(entries.filter(([key]) => !isOwn(key)))
  }
}

/** A schema's keywords that stay beside its `allOf`, and the others. */
export const splitOwnKeywords = (schema: SchemaObject): Split => split(schema, isOwnKeyword)

/** Whether the `allOf` of `schema` composes members. An `allOf` of one member is that member, with its examples. */
export const isComposed = (schema: SchemaObject): boolean => Array.isArray(schema.allOf) && schema.allOf.length > 1

/**
 * The keywords of a wrapper that stay out of the merge of its `allOf`, and
 * the others. Where a ref stays a ref, they are all of `OWN_KEYWORDS`.
 */
export const splitWrapper = (schema: SchemaObject, keptRefs: KeptRefs | undefined): Split => {
  if (keptRefs?.holds(schema)) {
    return splitOwnKeywords(schema)
  }

  return isComposed(schema) ? split(schema, isExampleKeyword) : { own: {}, rest: schema }
}

type WithoutJoinedExamplesArgs = {
  first: SchemaOrReference
  second: SchemaOrReference
  merged: SchemaOrReference
}

/**
 * `merged` without examples when `first` and `second` both shape it: an
 * example of one is not an example of the two. A ref, an empty schema and one
 * of only `SITE_KEYWORDS` leave the other schema, and its examples, as they are.
 */
export const withoutJoinedExamples = ({ first, second, merged }: WithoutJoinedExamplesArgs): SchemaOrReference => {
  const isShape = (schema: SchemaOrReference): boolean =>
    !isRef(schema) && Object.keys(schema).some(key => !SITE_KEYWORDS.includes(key))

  return isShape(first) && isShape(second) ? withoutExamples(merged) : merged
}

/** `schema` without its examples and those of its union members, which keep their steps. A `$ref` keeps those of its target. */
export const withoutExamples = (schema: SchemaOrReference): SchemaOrReference => {
  if (isRef(schema)) {
    return schema
  }

  return (['oneOf', 'anyOf'] as const).reduce<SchemaObject>((acc, group) => {
    const members = acc[group]

    return Array.isArray(members)
      ? {
          ...acc,
          [group]: toMemberList(
            toPlacedMembers(members).map(({ member, steps }) => ({ member: withoutExamples(member), steps }))
          )
        }
      : acc
  }, split(schema, isExampleKeyword).rest)
}

/** A merge result with the wrapper's own keywords, which win, put back on it. */
export const withOwnKeywords = (merged: SchemaOrReference, own: SchemaObject): SchemaOrReference => {
  if (isEmpty(own)) {
    return merged
  }

  return isRef(merged) ? { ...own, allOf: [merged] } : { ...merged, ...own }
}

type Intersection = { own: SchemaObject; members: SchemaOrReference[] }

/** The parts of a kept ref, or of a schema in the raw form of an intersection; `undefined` for any other schema. */
export const toIntersectionParts = (schema: SchemaOrReference, keptRefs: KeptRefs): Intersection | undefined => {
  if (isRef(schema)) {
    return keptRefs.has(schema) ? { own: {}, members: [schema] } : undefined
  }

  if (!Array.isArray(schema.allOf)) {
    return undefined
  }

  const { allOf, ...keywords } = schema
  const isKept = (member: SchemaOrReference): boolean => isRef(member) && keptRefs.has(member)
  const others = allOf.filter(member => !isKept(member))

  return Object.keys(keywords).every(isOwnKeyword) &&
    allOf.some(isKept) &&
    others.length <= 1 &&
    others.every(member => !isRef(member) && !Array.isArray(member.allOf))
    ? { own: keywords, members: allOf }
    : undefined
}

type MergeKeptArgs = {
  first: SchemaOrReference
  second: SchemaOrReference
  keptRefs: KeptRefs
  /** Merges two schemas that hold no kept ref. */
  merge: (first: SchemaOrReference, second: SchemaOrReference) => SchemaOrReference
  /** Merges a schema's own `allOf`. */
  mergeAllOf: (schema: SchemaObject) => SchemaOrReference
  readRef: (ref: ReferenceObject) => SchemaObject
  normalize: (schema: SchemaObject) => SchemaObject
}

/**
 * Merges two schemas where at least one is a kept ref or an intersection: the
 * kept refs stay, and the others merge into one member, at the place of the
 * first of them.
 */
export const mergeKept = ({
  first,
  second,
  keptRefs,
  merge,
  mergeAllOf,
  readRef,
  normalize
}: MergeKeptArgs): SchemaOrReference => {
  const toParts = (schema: SchemaOrReference, other: SchemaOrReference): Intersection => {
    const parts = toIntersectionParts(schema, keptRefs)

    if (parts !== undefined) {
      return { ...parts, members: parts.members.map(member => (isRef(member) ? member : normalize(member))) }
    }

    if (isRef(schema)) {
      // The other side keeps a ref to the same target: the two are one ref.
      const isKept = toIntersectionParts(other, keptRefs)?.members.some(
        member => isRef(member) && isSameTarget(member, schema)
      )

      return isKept ? { own: {}, members: [schema] } : toParts(readRef(schema), other)
    }

    if (schema.allOf?.length === 0) {
      throw new Error('Empty allOf')
    }

    return schema.allOf ? toParts(mergeAllOf(schema), other) : { own: {}, members: [schema] }
  }

  const firstParts = toParts(first, second)
  const secondParts = toParts(second, first)

  const members = secondParts.members.reduce<SchemaOrReference[]>((acc, member) => {
    const index = acc.findIndex(other => (isRef(member) ? isRef(other) && isSameTarget(other, member) : !isRef(other)))
    const other = acc[index]

    if (other === undefined) {
      return [...acc, member]
    }

    const joined =
      isRef(other) && isRef(member)
        ? keptRefs.copy(member, keptRefs.copy(other, { ...other, ...member }))
        : withoutJoinedExamples({ first: other, second: member, merged: merge(other, member) })

    return acc.map((each, at) => (at === index ? joined : each))
  }, firstParts.members.filter(member => !isEmpty(member)))

  return toRawIntersection({ own: { ...firstParts.own, ...secondParts.own }, members })
}

const isSameTarget = (first: ReferenceObject, second: ReferenceObject): boolean =>
  toRefPointer(toRefParts({ $ref: first.$ref })) === toRefPointer(toRefParts({ $ref: second.$ref }))

const toRawIntersection = ({ own, members }: Intersection): SchemaOrReference => {
  const [only] = members

  return isEmpty(own) && members.length === 1 && only !== undefined && isRef(only) ? only : { ...own, allOf: members }
}

/**
 * The parts of a finished merge, to parse: the keywords that say how the whole
 * value is used move from the one member that is not a ref to the intersection.
 */
export const toSiteIntersection = ({ own, members }: Intersection): Intersection => {
  const moved = members.map(member => (isRef(member) ? { own: {}, rest: member } : toSiteSplit(member)))

  return {
    own: moved.reduce<SchemaObject>((acc, { own: site }) => ({ ...acc, ...site }), own),
    members: moved.map(({ rest }) => rest).filter(member => !isEmpty(member))
  }
}

const OBJECT_KEYWORDS = ['required', 'minProperties', 'maxProperties', 'additionalProperties']
const ARRAY_KEYWORDS = ['minItems', 'maxItems', 'uniqueItems']
const STRING_KEYWORDS = ['minLength', 'maxLength', 'pattern']
const NUMBER_KEYWORDS = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf']

/**
 * A member with the keywords of one type and no shape (`{ required: ['id'] }`),
 * as that type, and the same for the members of its `oneOf` or `anyOf`: the
 * type was in the kept ref, and a schema with no type loses them.
 */
export const withKeywordType = (member: SchemaOrReference): SchemaOrReference => {
  if (isRef(member) || !isPlainObject(member) || ['type', 'properties', 'items', 'enum'].some(key => key in member)) {
    return member
  }

  if (Array.isArray(member.oneOf) || Array.isArray(member.anyOf)) {
    return {
      ...member,
      ...(Array.isArray(member.oneOf) ? { oneOf: member.oneOf.map(withKeywordType) } : {}),
      ...(Array.isArray(member.anyOf) ? { anyOf: member.anyOf.map(withKeywordType) } : {})
    }
  }

  const hasKeyword = (keywords: string[]): boolean => keywords.some(keyword => keyword in member)

  if (hasKeyword(OBJECT_KEYWORDS)) {
    return { ...member, type: 'object' }
  }

  if (hasKeyword(ARRAY_KEYWORDS)) {
    return { ...member, type: 'array', items: {} }
  }

  if (hasKeyword(STRING_KEYWORDS)) {
    return { ...member, type: 'string' }
  }

  return hasKeyword(NUMBER_KEYWORDS) ? { ...member, type: 'number' } : member
}

/** `schema` with a `null` member of its `oneOf` or `anyOf` written as `nullable`. */
const withoutNullMember = (schema: SchemaObject): SchemaObject =>
  (['oneOf', 'anyOf'] as const).reduce<SchemaObject>((acc, group) => {
    const members = acc[group]

    if (!Array.isArray(members) || !members.every(isPlainObject) || !hasNullMember(members)) {
      return acc
    }

    const { [group]: _group, ...rest } = acc
    const others = members.filter(member => !hasNullMember([member]))

    return { ...rest, ...(others.length > 0 ? { [group]: others } : {}), nullable: true }
  }, schema)

/** `member` without its `null` example, also in `examples`: the parser takes `example` back from the first entry there. */
const withoutNullExample = ({ example: _example, ...member }: SchemaObject & { examples?: unknown }): SchemaObject =>
  Array.isArray(member.examples)
    ? Object.assign({}, member, { examples: member.examples.filter((value: unknown) => value !== null) })
    : member

const toSiteSplit = (written: SchemaObject): Split => {
  const member = withoutNullMember(written)

  if (isNullOnly(member)) {
    return { own: { nullable: true }, rest: {} }
  }

  // The member is not nullable when its `nullable` moves, so a `null` example is left out.
  const hasNullExample = member.example === null && member.nullable === true
  const { own, rest } = split(hasNullExample ? withoutNullExample(member) : member, key => SITE_KEYWORDS.includes(key))

  return member.nullable === true && Array.isArray(rest.enum)
    ? { own, rest: { ...rest, enum: rest.enum.filter((value: unknown) => value !== null) } }
    : { own, rest }
}
