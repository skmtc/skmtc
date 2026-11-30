/**
 * A Python string literal for any string, in double quotes.
 *
 * Every escape that JSON writes (`\"`, `\\`, `\n`, `\uXXXX`) has the same
 * meaning in a Python string literal, so the JSON form is the literal.
 *
 * @example
 * ```typescript
 * toStringLiteral('fine-tune')  // '"fine-tune"'
 * toStringLiteral('say "hi"')   // '"say \\"hi\\""'
 * ```
 */
export const toStringLiteral = (value: string): string => JSON.stringify(value)
