/**
 * The value at `path` in `value`. Each step is one literal key, so a key with
 * dots or brackets (an operation path) stays whole. A step reads only an own
 * property, so a key such as `constructor` or `__proto__` that the value does
 * not have gives `undefined`, not the property its prototype holds. A step
 * from `undefined` or `null` gives `undefined`.
 */
export const getPath = (value: unknown, path: readonly [string, ...string[]]): unknown =>
  path.reduce<unknown>((current, key) => {
    if (current === undefined || current === null) {
      return undefined
    }

    const object: object = Object(current)

    return Object.hasOwn(object, key) ? Reflect.get(object, key) : undefined
  }, value)
