/**
 * A string of the document as a Go string literal, in double quotes.
 *
 * A JSON string is a Go interpreted string: each escape that JSON writes
 * (`\"`, `\\`, `\n`, ` `) is one that Go reads.
 */
export const toStringLiteral = (value: string): string => JSON.stringify(value)
