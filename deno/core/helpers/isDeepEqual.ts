/**
 * Whether two values have the same content.
 *
 * - Primitives and functions are equal to themselves; `NaN` equals `NaN`, and
 *   `0` equals `-0`.
 * - Arrays are equal item by item; a hole is `undefined`.
 * - Objects need one constructor and the same own enumerable keys, in any
 *   order: `{ a: undefined }` is not `{}`. Private fields are not read.
 * - Dates and boxed booleans, numbers and strings are equal by value, regular
 *   expressions by source and flags, errors by name and message, typed arrays
 *   by their items, and maps and sets by their entries in any order.
 * - Cycles of the same shape are equal.
 * - Every other kind of object (an `ArrayBuffer`, a `DataView`, a boxed symbol
 *   or bigint, a promise) is equal to itself only. A boxed primitive is not
 *   equal to the primitive.
 */
export const isDeepEqual = (left: unknown, right: unknown): boolean =>
  isEqualWithin(left, right, new Map())

/** Each object under comparison and the one it is compared with, both ways: how a cycle ends. */
type Pairs = Map<object, object>

const isEqualWithin = (left: unknown, right: unknown, pairs: Pairs): boolean => {
  if (left === right || (Number.isNaN(left) && Number.isNaN(right))) {
    return true
  }

  if (!isObject(left) || !isObject(right)) {
    return false
  }

  const tag = toTag(left)

  if (tag !== toTag(right)) {
    return false
  }

  const partner = pairs.get(left)

  if (partner !== undefined && pairs.has(right)) {
    return partner === right && pairs.get(right) === left
  }

  pairs.set(left, right).set(right, left)
  const result = isSameContent({ left, right, tag, pairs })
  pairs.delete(left)
  pairs.delete(right)

  return result
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

const toTag = (value: object): string => Object.prototype.toString.call(value)

type IsSameContentArgs = {
  left: object
  right: object
  /** The tag of both. */
  tag: string
  pairs: Pairs
}

const isSameContent = ({ left, right, tag, pairs }: IsSameContentArgs): boolean => {
  switch (tag) {
    case '[object Object]':
      return isSameObject(left, right, pairs)
    case '[object Array]':
      return Array.isArray(left) && Array.isArray(right) && isSameItems(left, right, pairs)
    case '[object Map]':
      return (
        left instanceof Map && right instanceof Map && isSameUnordered([...left], [...right], pairs)
      )
    case '[object Set]':
      return (
        left instanceof Set && right instanceof Set && isSameUnordered([...left], [...right], pairs)
      )
    case '[object Boolean]':
    case '[object Number]':
    case '[object Date]':
      return isEqualWithin(Number(left), Number(right), pairs)
    case '[object String]':
    case '[object RegExp]':
      return String(left) === String(right)
    case '[object Error]':
      return left instanceof Error && right instanceof Error && isSameError(left, right)
    default:
      // The indices of a typed array are its own enumerable keys.
      return isTypedArray(left) && isSameObject(left, right, pairs)
  }
}

const isSameError = (left: Error, right: Error): boolean =>
  left.name === right.name && left.message === right.message

const isTypedArray = (value: object): boolean =>
  ArrayBuffer.isView(value) && !(value instanceof DataView)

const isSameObject = (left: object, right: object, pairs: Pairs): boolean => {
  const keys = toEnumerableKeys(left)

  return (
    keys.length === toEnumerableKeys(right).length &&
    keys.every(
      key =>
        Object.hasOwn(right, key) &&
        isEqualWithin(Reflect.get(left, key), Reflect.get(right, key), pairs)
    ) &&
    // An own `constructor` key is data, such as a property of that name: it
    // was compared with the other keys.
    (keys.includes('constructor') || isSameConstructor(left, right))
  )
}

const toEnumerableKeys = (value: object): PropertyKey[] =>
  Reflect.ownKeys(value).filter(key => Object.prototype.propertyIsEnumerable.call(value, key))

/** An object with no prototype has no constructor, and matches an object literal. */
const isSameConstructor = (left: object, right: object): boolean =>
  left.constructor === right.constructor || !('constructor' in left && 'constructor' in right)

const isSameItems = (left: unknown[], right: unknown[], pairs: Pairs): boolean =>
  left.length === right.length &&
  // `Array.from` reads a hole as `undefined`, where `every` would skip it.
  Array.from(left).every((item, index) => isEqualWithin(item, right[index], pairs))

const isSameUnordered = (left: unknown[], right: unknown[], pairs: Pairs): boolean => {
  const unmatched = [...right]

  return (
    left.length === right.length &&
    left.every(item => {
      const index = unmatched.findIndex(other => isEqualWithin(item, other, pairs))

      if (index === -1) {
        return false
      }

      unmatched.splice(index, 1)

      return true
    })
  )
}
