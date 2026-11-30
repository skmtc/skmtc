import { csHardKeywords } from './hardKeywords.ts'

/**
 * The positions of a name that have different rules in C#:
 *
 * - `identifier`: a property, a method or a parameter.
 * - `type`: a class, a record, an interface or an enum. It also needs `@` for
 *   names such as `file` and `record`.
 *
 * For a namespace, use {@link import('./toNamespaceName.ts').toNamespaceName}.
 */
export type CsNameType = 'identifier' | 'type'

/** Arguments for {@link sanitize}. */
export type CsSanitizeArgs = {
  /** The position of the name. */
  type: CsNameType
  /**
   * What to do when C# cannot have this name, even with `@`: `clean` changes
   * the name, and `throw` throws an error. Defaults to `clean`.
   */
  onFail?: 'clean' | 'throw'
}

/** The result of {@link sanitize}. In a template, it gives the code for the name. */
export type CsSanitizedName = {
  /**
   * The name without `@`. If it is not the name in the document, the code
   * needs an attribute such as `[JsonPropertyName]`.
   */
  name: string
  /** The name as code, with `@` if it needs one. */
  toString: () => string
}

// The characters that a C# name cannot have. C# does not permit a character
// above U+FFFF, even when it is a letter.
const invalidCharacters = /[^\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}]|[\u{10000}-\u{10FFFF}]/gu

const validStart = /^[\p{L}\p{Nl}_]/u

// C# does not let code declare a type with the name `file`, `required` or
// `scoped`. It reads `is not` as a pattern, and `public record? X` as a record.
const reservedTypeNames: ReadonlySet<string> = new Set([
  'file',
  'not',
  'record',
  'required',
  'scoped'
])

/**
 * Makes a name valid for its position in C# code.
 *
 * It does not select the case of a name, and it does not look for two names
 * that become the same.
 *
 * @example
 * ```typescript
 * `${sanitize('class', { type: 'identifier' })}` // '@class'
 * `${sanitize('file', { type: 'type' })}`        // '@file'
 * `${sanitize('1st', { type: 'identifier' })}`   // '_1st'
 * sanitize('1st', { type: 'identifier', onFail: 'throw' }) // throws
 * ```
 */
export const sanitize = (
  name: string,
  { type, onFail = 'clean' }: CsSanitizeArgs
): CsSanitizedName => {
  const stripped = name.replace(invalidCharacters, '')
  const cleaned = validStart.test(stripped) ? stripped : `_${stripped}`

  if (cleaned !== name && onFail === 'throw') {
    throw new Error(`'${name}' is not a valid C# ${type} name`)
  }

  const isReserved =
    csHardKeywords.has(cleaned) || (type === 'type' && reservedTypeNames.has(cleaned))

  return { name: cleaned, toString: () => (isReserved ? `@${cleaned}` : cleaned) }
}
