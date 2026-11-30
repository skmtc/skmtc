import { handleKey } from '@/src/identifiers.ts'
import { List } from '@/src/List.ts'
import { toParameterVariable } from '@/src/toParameterVariable.ts'
import type { Stringable } from '@skmtc/core'

/**
 * Makes a property name into one item of an object destructuring pattern. A
 * name that cannot be a variable gets the variable of
 * {@link toParameterVariable}: `default` gives `default: defaultValue`.
 *
 * Two names can give one variable (`a-b` and `aB`), and a pattern with both
 * does not parse. To make a name for a declaration, use
 * {@link sanitizeIdentifier}.
 *
 * @example Destructure the properties of an object
 * ```typescript
 * import { List, sanitizePropertyName } from '@skmtc/lang-typescript'
 *
 * const names = { id: true, 'my-prop': true, default: true }
 *
 * List.fromKeys(names).toObject(sanitizePropertyName).toString()
 * // {id, 'my-prop': myProp, default: defaultValue}
 * ```
 */
export const sanitizePropertyName = (propertyName: string): string | Stringable => {
  const variable = toParameterVariable(propertyName)

  return variable === propertyName
    ? propertyName
    : List.toKeyValue(handleKey(propertyName), variable)
}
