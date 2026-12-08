/** A value that JSON can hold. `null` is a value. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

const isPlainObject = (value: object): value is Record<string, unknown> => {
  const prototype = Object.getPrototypeOf(value)

  return prototype === Object.prototype || prototype === null
}

/** True when `value` is a {@link JsonValue}: a plain value, array or object, all the way down. */
export const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true
  }

  if (typeof value === 'number') {
    return Number.isFinite(value)
  }

  if (Array.isArray(value)) {
    return value.every(isJsonValue)
  }

  return typeof value === 'object' && isPlainObject(value) && Object.values(value).every(isJsonValue)
}

/**
 * True when `value` is a {@link JsonValue} other than `null`. A parser checks
 * with it the `example` or `default` of a schema that takes a value of any
 * type (a union, an intersection, a schema with no type). `null` is left to
 * the schema's `nullable`. A YAML reader can give a value that is not JSON,
 * such as a `Date` for `example: 2024-01-15`.
 */
export const isNonNullJsonValue = (value: unknown): value is Exclude<JsonValue, null> => {
  return value !== null && isJsonValue(value)
}
