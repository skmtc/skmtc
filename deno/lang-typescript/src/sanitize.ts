import { handleKey } from '@/src/identifiers.ts'
import { sanitizeIdentifier } from '@/src/sanitizeIdentifier.ts'

/**
 * The positions of a name that have different rules in TypeScript:
 *
 * - `property`: a key of an object or a type. Any name can be a key.
 * - `variable`: a `const`, a parameter or a function. It cannot be a reserved
 *   word.
 * - `type`: a type alias, an interface or a class. It cannot be a reserved word
 *   or a built-in type such as `string`.
 */
export type TsNameType = 'property' | 'variable' | 'type'

/** Arguments for {@link sanitize}. */
export type TsSanitizeArgs = {
  /** The position of the name. */
  type: TsNameType
  /**
   * What to do when the position cannot have this name, even in quotes:
   * `clean` changes the name, and `throw` throws an error. Defaults to `clean`.
   */
  onFail?: 'clean' | 'throw'
}

/** The result of {@link sanitize}. In a template, it gives the code for the name. */
export type TsSanitizedName = {
  /** The name without quotes. If it is not the input, `sanitize` changed it. */
  name: string
  /** The name as code, in quotes if it needs them. */
  toString: () => string
}

/**
 * Makes a name valid for its position in TypeScript code.
 *
 * It does not select the case of a name, and it does not look for two names
 * that become the same.
 *
 * @example
 * ```typescript
 * `${sanitize('user-id', { type: 'property' })}` // "'user-id'"
 * `${sanitize('class', { type: 'variable' })}`   // 'classValue'
 * `${sanitize('string', { type: 'type' })}`      // 'stringValue'
 * sanitize('class', { type: 'variable', onFail: 'throw' }) // throws
 * ```
 */
export const sanitize = (
  name: string,
  { type, onFail = 'clean' }: TsSanitizeArgs
): TsSanitizedName => {
  if (type === 'property') {
    // In an object literal, `__proto__: value` sets the prototype, even in
    // quotes. In brackets, it is a property.
    return { name, toString: () => (name === '__proto__' ? `['__proto__']` : handleKey(name)) }
  }

  const identifier = sanitizeIdentifier(name)
  const cleaned =
    type === 'type' && builtInTypeNames.has(identifier) ? `${identifier}Value` : identifier

  if (cleaned !== name && onFail === 'throw') {
    throw new Error(`'${name}' is not a valid TypeScript ${type} name`)
  }

  return { name: cleaned, toString: () => cleaned }
}

// TypeScript does not let code declare a type with the name of a built-in type.
// For the others, some code that declares or uses the type is not valid. For
// example, `export type as = …` and `{ x: readonly }` do not parse.
const builtInTypeNames: ReadonlySet<string> = new Set([
  'any',
  'as',
  'bigint',
  'boolean',
  'infer',
  'intrinsic',
  'keyof',
  'never',
  'number',
  'object',
  'readonly',
  'string',
  'symbol',
  'undefined',
  'unique',
  'unknown'
])
