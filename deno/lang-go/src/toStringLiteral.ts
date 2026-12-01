/** The byte order mark, U+FEFF. It is made here so that this file does not hold one. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff)

/** The six characters of the escape that Go reads as U+FEFF. */
const BYTE_ORDER_MARK_ESCAPE = `${String.fromCharCode(0x5c)}ufeff`

/**
 * A string of the document as a Go string literal, in double quotes.
 *
 * A JSON string is a Go interpreted string: each escape that JSON writes
 * (for a quote, a backslash, a line break, a line separator) is one that
 * Go reads. Two characters need more, because Go refuses them in a source
 * file:
 *
 * - half of a surrogate pair, which is not a character. It becomes
 *   U+FFFD, the replacement character;
 * - U+FEFF, the byte order mark, which Go allows at the start of a file
 *   only. It is written as its escape.
 */
export const toStringLiteral = (value: string): string =>
  JSON.stringify(value.toWellFormed()).replaceAll(BYTE_ORDER_MARK, BYTE_ORDER_MARK_ESCAPE)
