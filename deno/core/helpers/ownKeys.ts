/**
 * Writes `value` at `key` of `record` as an own, enumerable property.
 *
 * A name from the document or the config can be `__proto__`. On a runtime
 * that keeps the `__proto__` accessor of `Object.prototype` (Node.js,
 * workerd), an assignment to that key sets the prototype of `record` and
 * adds no entry, so this key is defined instead.
 */
export const setOwn = <T>(record: Record<string, T>, key: string, value: NoInfer<T>): void => {
  if (key === '__proto__') {
    Object.defineProperty(record, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true
    })
  } else {
    record[key] = value
  }
}

/**
 * The own child record of `record` at `key`. When `record` has no own
 * property at `key`, a new empty record is added there with {@link setOwn}
 * and returned. An inherited property, such as `Object.prototype` at
 * `__proto__` or `Object` at `constructor`, is never returned.
 */
export const toOwnChild = <T>(
  record: Record<string, Record<string, T>>,
  key: string
): Record<string, T> => {
  if (Object.hasOwn(record, key)) {
    return record[key]
  }

  const child: Record<string, T> = {}
  setOwn(record, key, child)

  return child
}
