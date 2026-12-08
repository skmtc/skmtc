import { type Maybe, Nothing, nothing, Present } from '@/dsl/Nothing.ts'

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
 * An `example` or `default` that any type can take, as an OAS class holds it:
 * `nothing` when the document leaves it out, else the value. `null` is a
 * value. A value JSON cannot hold (it cannot come from a document) is
 * `nothing` too.
 */
export const toJsonValue = (value: unknown): Maybe<JsonValue> => {
  // `nothing` is a class instance, not JSON: test it first.
  return value === undefined || Nothing.is(value) || !isJsonValue(value) ? nothing : new Present(value)
}
