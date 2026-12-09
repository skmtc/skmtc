import { isEmpty } from '@/helpers/isEmpty.ts'

/**
 * `undefined` for an empty object or array, else the value itself.
 *
 * The OAS classes give an empty collection for a field the document leaves
 * out. When a class is written back out as JSON (`toJSON`, and `toJsonSchema` in `core/test/`),
 * this leaves the empty collection out again. OpenAPI 3.0's JSON Schema also
 * requires at least one item in `required`.
 */
export const omitEmpty = <T extends object>(value: T): T | undefined => {
  return isEmpty(value) ? undefined : value
}
