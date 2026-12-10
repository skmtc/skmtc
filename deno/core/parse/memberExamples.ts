/**
 * The examples of an `allOf` of two or more members. An `example` is an
 * example of the schema it is written on, and not of a merge with that schema
 * as a member. So the members enter the merge without their examples, and the
 * merged schema has only those written beside the `allOf`.
 */

import type { OpenAPIV3 } from 'openapi-types'
import { isPlainObject } from '@/parse/isPlainObject.ts'

type SchemaObject = OpenAPIV3.SchemaObject

const EXAMPLE_KEYWORDS = ['example', 'examples']

const isExampleKeyword = (key: string): boolean => EXAMPLE_KEYWORDS.includes(key)

const pick = (schema: SchemaObject, isKept: (key: string) => boolean): SchemaObject =>
  Object.fromEntries(Object.entries(schema).filter(([key]) => isKept(key)))

/** Whether the `allOf` of `schema` merges members. An `allOf` of one member is that member, with its examples. */
export const isComposed = (schema: SchemaObject): boolean => Array.isArray(schema.allOf) && schema.allOf.length > 1

/** The part of the merge settings that says whether a schema enters the merge with its examples. */
type MemberSystem = {
  memberExamples?: 'omit'
}

/**
 * `schema` as a merge reads it: without its examples where it is a member of
 * an `allOf` of two or more (`memberExamples`). The merge calls it for the
 * two schemas of each pair, and for the `$ref` target that it compares the
 * merge of a pair with.
 */
export const toMember = (schema: SchemaObject, system: MemberSystem): SchemaObject =>
  system.memberExamples === 'omit' && isPlainObject(schema) && Object.keys(schema).some(isExampleKeyword)
    ? pick(schema, key => !isExampleKeyword(key))
    : schema

/** The examples beside an `allOf`, and the other keywords of the schema. */
type OwnExamples = {
  own: SchemaObject
  rest: SchemaObject
}

/**
 * The examples beside an `allOf` of two or more members, which are those of
 * the merged schema, and the other keywords. For an `allOf` of one member
 * nothing is split off: the examples merge with those of the member.
 */
export const splitOwnExamples = (schema: SchemaObject): OwnExamples =>
  isComposed(schema)
    ? { own: pick(schema, isExampleKeyword), rest: pick(schema, key => !isExampleKeyword(key)) }
    : { own: {}, rest: schema }
