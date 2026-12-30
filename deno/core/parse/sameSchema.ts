import { isDeepEqual } from '@/helpers/isDeepEqual.ts'
import { isExampleKeyword } from '@/parse/mergedExamples.ts'

/**
 * Whether two schemas of a document say the same. They are equal by content,
 * and `required` and `enum` are sets at each level: the order of their items
 * changes nothing, and neither does an item that is there twice. An `example`
 * or `examples` says nothing about which values are valid, so it is left out
 * at each level: the merge of two schemas removes the examples of a property
 * that both limit, and the target of a `$ref` still has them. Shared by the
 * 3.0, 3.1 and 3.2 parsers.
 */
export const isSameSchema = (left: unknown, right: unknown): boolean =>
  isDeepEqual(toComparable(left), toComparable(right))

/** The keywords whose value is one schema. */
const SCHEMA_KEYWORDS = ['items', 'additionalProperties', 'not', 'contentSchema']

/** The keywords whose value is a list of schemas. */
const SCHEMA_LIST_KEYWORDS = ['allOf', 'oneOf', 'anyOf', 'prefixItems']

/** The keywords whose value is a map of schemas by name. */
const SCHEMA_MAP_KEYWORDS = ['properties', 'patternProperties']

/** The keywords whose value is a set, written as a list. */
const SET_KEYWORDS = ['required', 'enum']

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The schema without its examples, and with each set in one order and without duplicates. A value that is not a
 * schema, such as a `default`, is not read.
 */
const toComparable = (schema: unknown): unknown =>
  isRecord(schema)
    ? Object.fromEntries(
        Object.entries(schema)
          .filter(([key]) => !isExampleKeyword(key))
          .map(([key, value]) => [key, toComparableKeyword(key, value)])
      )
    : schema

const toComparableKeyword = (key: string, value: unknown): unknown => {
  if (SET_KEYWORDS.includes(key) && Array.isArray(value)) {
    return [...new Set(value.map(item => JSON.stringify(item)))].sort()
  }

  if (SCHEMA_LIST_KEYWORDS.includes(key) && Array.isArray(value)) {
    return value.map(toComparable)
  }

  if (SCHEMA_MAP_KEYWORDS.includes(key) && isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, toComparable(item)]))
  }

  return SCHEMA_KEYWORDS.includes(key) ? toComparable(value) : value
}
