import { isIdentifierName } from '@/src/isIdentifierName.ts'
import { List } from '@skmtc/core/List'
import { camelCase } from '@skmtc/core'
import { protectedKeywords } from './protectedKeywords.ts'
import { handleKey } from '@/src/identifiers.ts'
import type { Stringable } from '@skmtc/core'

/**
 * Makes a property name into one item of an object destructuring pattern. It
 * adds a variable name for a name that is not an identifier, and for some
 * keywords. To make a name for a declaration, use {@link sanitizeIdentifier}.
 *
 * Some names give a pattern that does not parse:
 *
 * - Some reserved words, such as `class` and `import`, get no new name.
 * - The properties of `Object.prototype`, such as `constructor` and
 *   `toString`, get the source of a function as their variable.
 * - For other names, the variable is not valid: `1st` gives `'1st': 1st`,
 *   `-default` gives `'-default': default`, and `-` gives no variable.
 *
 * @example Destructure the properties of an object
 * ```typescript
 * import { List } from '@skmtc/core/List'
 * import { sanitizePropertyName } from '@skmtc/lang-typescript'
 *
 * const names = { id: true, 'my-prop': true, default: true }
 *
 * `{${new List(Object.keys(names).map(sanitizePropertyName))}}`
 * // {id, 'my-prop': myProp, default: defaultValue}
 * ```
 */
export const sanitizePropertyName = (propertyName: string): string | Stringable => {
  const sanitizedKeyword = protectedKeywords[propertyName]

  if (sanitizedKeyword) {
    return new List([propertyName, sanitizedKeyword], ': ')
  }

  if (!isIdentifierName(propertyName)) {
    return new List([handleKey(propertyName), camelCase(propertyName)], ': ')
  }

  return propertyName
}
