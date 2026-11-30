import { isKtIdentifierName, ktHardKeywords } from './hardKeywords.ts'

/**
 * The positions of a name that have different rules in Kotlin. There is one:
 * classes, functions, properties and parameters have the same rules. For a
 * package, use {@link import('./toPackageName.ts').toPackageName}.
 */
export type KtNameType = 'identifier'

/** Arguments for {@link sanitize}. */
export type KtSanitizeArgs = {
  /** The position of the name. */
  type: KtNameType
  /**
   * What to do when Kotlin cannot have this name, even in backticks: `clean`
   * changes the name, and `throw` throws an error. Defaults to `clean`.
   */
  onFail?: 'clean' | 'throw'
}

/** The result of {@link sanitize}. In a template, it gives the code for the name. */
export type KtSanitizedName = {
  /**
   * The name without backticks. If it is not the name in the document, the
   * code needs an annotation such as `@JsonProperty`.
   */
  name: string
  /** The name as code, in backticks if it needs them. */
  toString: () => string
}

// The JVM does not permit these characters in a name, even in backticks.
// Backticks and line breaks would end the name. The name of a class is also
// the name of its file, which cannot have a NUL, so no control character stays.
const unescapableCharacters = /[.;:\\/[\]<>`\p{Cc}]/gu

/**
 * Makes a name valid in Kotlin code.
 *
 * It does not select the case of a name, and it does not look for two names
 * that become the same.
 *
 * @example
 * ```typescript
 * `${sanitize('object', { type: 'identifier' })}` // '`object`'
 * `${sanitize('a.b', { type: 'identifier' })}`    // 'ab'
 * sanitize('a.b', { type: 'identifier', onFail: 'throw' }) // throws
 * ```
 */
export const sanitize = (
  name: string,
  { onFail = 'clean' }: KtSanitizeArgs
): KtSanitizedName => {
  const cleaned = name.replace(unescapableCharacters, '') || '_'

  if (cleaned !== name && onFail === 'throw') {
    throw new Error(`'${name}' is not a valid Kotlin name`)
  }

  return { name: cleaned, toString: () => (isPlain(cleaned) ? cleaned : `\`${cleaned}\``) }
}

const isPlain = (name: string): boolean => {
  return (
    isKtIdentifierName(name) &&
    !ktHardKeywords.has(name) &&
    !ambiguousSoftKeywords.has(name) &&
    // Kotlin reserves the names that have only underscores.
    !/^_+$/.test(name)
  )
}

// Soft keywords that can be the name of a declaration, but that do not compile
// in some places that use the name. For example, `val x: dynamic` does not
// compile, and an enum entry cannot be `init`.
const ambiguousSoftKeywords: ReadonlySet<string> = new Set([
  'by',
  'constructor',
  'context',
  'dynamic',
  'init',
  'suspend'
])
