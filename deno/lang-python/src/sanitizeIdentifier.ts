import { pyKeywords } from '@/src/keywords.ts'

/**
 * A name that Python accepts as an identifier, made from any string.
 *
 * - A character that an identifier cannot hold becomes `_`.
 * - A name that starts with a digit, and the empty name, get a leading `_`.
 * - A keyword gets a trailing `_`, as PEP 8 recommends (`class_`, `from_`).
 *
 * The result is a different name from the input when a repair was
 * necessary. Where the name must match a key on the wire, the generator
 * compares the two and writes the alias of its library.
 *
 * @example
 * ```typescript
 * sanitizeIdentifier('pet_id')     // 'pet_id'
 * sanitizeIdentifier('class')      // 'class_'
 * sanitizeIdentifier('2fa')        // '_2fa'
 * sanitizeIdentifier('first-name') // 'first_name'
 * ```
 */
export const sanitizeIdentifier = (name: string): string => {
  const cleaned = name.replace(/[^A-Za-z0-9_]/g, '_')

  const led = /^[A-Za-z_]/.test(cleaned) ? cleaned : `_${cleaned}`

  return pyKeywords.has(led) ? `${led}_` : led
}
