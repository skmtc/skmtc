import { isPlainObject } from '@/parse/isPlainObject.ts'

/** A member of a union that says only "or null": `{ type: 'null' }`. */
const isNullMember = (member: unknown): boolean => isPlainObject(member) && member.type === 'null'

const hasProperties = (schema: Record<string, unknown>): boolean =>
  isPlainObject(schema.properties) && Object.keys(schema.properties).length > 0

/** An `enum` with one value is a constant, and `true` or `false` are not names. */
const isEnum = (schema: Record<string, unknown>): boolean =>
  Array.isArray(schema.enum) &&
  schema.type !== 'boolean' &&
  schema.enum.filter(value => value !== null).length > 1

/** `anyOf: [X, { type: 'null' }]` is `X` that can be null, and not a choice. */
const isUnion = (schema: Record<string, unknown>): boolean =>
  [schema.oneOf, schema.anyOf].some(
    members => Array.isArray(members) && members.filter(member => !isNullMember(member)).length > 1
  )

/** `allOf` with one member is a wrapper around that member. */
const isIntersection = (schema: Record<string, unknown>): boolean =>
  Array.isArray(schema.allOf) && schema.allOf.length > 1

/**
 * Whether an inline schema is a thing that most languages can write only
 * with a name: an object with properties, an enum, a union or an
 * intersection. A scalar, an array and a map (`additionalProperties` with no
 * `properties`) have a form with no name in each language, and stay where
 * they are.
 *
 * This reads the document as its author wrote it. The parser can read a
 * schema as another kind (`settings.parse`), so this is the usual case and
 * not the whole of the parser's rules.
 */
export const needsName = (schema: Record<string, unknown>): boolean =>
  hasProperties(schema) || isEnum(schema) || isUnion(schema) || isIntersection(schema)
