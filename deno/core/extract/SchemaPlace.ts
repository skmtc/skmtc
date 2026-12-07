import { isPlainObject } from '@/parse/isPlainObject.ts'
import type { PathStep } from '@/extract/toJsonPath.ts'

/** One place in a document that holds a schema. */
export type SchemaPlace = {
  /** What the place holds now. */
  value: unknown
  /** Puts another value in the place. */
  put: (value: unknown) => void
  /** The steps to the place, from where the caller counts them. */
  steps: PathStep[]
  /**
   * Whether a schema here can become a component. `false` for a member of
   * `allOf`: the parser merges the members into the schema that has them.
   */
  named: boolean
}

type InRecordArgs = {
  record: Record<string, unknown>
  key: string
  /** The steps to `record`. */
  lead: PathStep[]
  named?: boolean
}

/** The place of `key` in `record`. */
export const inRecord = ({ record, key, lead, named = true }: InRecordArgs): SchemaPlace => ({
  value: record[key],
  put: value => {
    record[key] = value
  },
  steps: [...lead, key],
  named
})

type InListArgs = {
  list: unknown[]
  /** The steps to `list`. */
  lead: PathStep[]
  named?: boolean
}

/** The place of each item of `list`. */
const inList = ({ list, lead, named = true }: InListArgs): SchemaPlace[] =>
  list.map((value, index) => ({
    value,
    put: next => {
      list[index] = next
    },
    steps: [...lead, index],
    named
  }))

const toRecordPlaces = (schema: Record<string, unknown>, keyword: string): SchemaPlace[] => {
  const record = schema[keyword]

  return isPlainObject(record)
    ? Object.keys(record).map(key => inRecord({ record, key, lead: [keyword] }))
    : []
}

const toListPlaces = (schema: Record<string, unknown>, keyword: string, named = true): SchemaPlace[] => {
  const list = schema[keyword]

  return Array.isArray(list) ? inList({ list, lead: [keyword], named }) : []
}

/** The keywords whose value is one schema. `additionalProperties: true` is no schema. */
const singleKeywords = ['items', 'additionalProperties', 'unevaluatedProperties']

/**
 * The places in `schema` that hold a schema, with their steps from `schema`.
 * The order is the same for each schema, whatever the order of its keys.
 */
export const toSchemaChildren = (schema: Record<string, unknown>): SchemaPlace[] => [
  ...toRecordPlaces(schema, 'properties'),
  ...singleKeywords
    .filter(keyword => isPlainObject(schema[keyword]))
    .map(key => inRecord({ record: schema, key, lead: [] })),
  ...toListPlaces(schema, 'prefixItems'),
  ...toListPlaces(schema, 'oneOf'),
  ...toListPlaces(schema, 'anyOf'),
  ...toListPlaces(schema, 'allOf', false)
]
