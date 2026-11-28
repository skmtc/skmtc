/**
 * The value at `path` in `value`. Each step is one literal key, so a key with
 * dots or brackets (an operation path) stays whole. A step from `undefined` or
 * `null` gives `undefined`.
 */
export const getPath = (value: unknown, path: readonly [string, ...string[]]): unknown =>
  path.reduce<unknown>(
    (current, key) =>
      current === undefined || current === null ? undefined : Reflect.get(Object(current), key),
    value
  )
