/** The byte order mark, U+FEFF. It is made here so that this file does not hold one. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff)

/** The six characters of the escape that Java reads as U+FEFF. */
const BYTE_ORDER_MARK_ESCAPE = `${String.fromCharCode(0x5c)}ufeff`

/**
 * A string of the document as a Java string literal, in double quotes.
 *
 * Each escape that JSON writes (for a quote, a backslash, a line break, a
 * control character) is one that Java reads. Two characters need more:
 *
 * - half of a surrogate pair, which is not a character. It becomes
 *   U+FFFD, the replacement character;
 * - U+FEFF, the byte order mark, which tools remove from a file. It is
 *   written as its escape.
 */
export const toStringLiteral = (value: string): string =>
  JSON.stringify(value.toWellFormed()).replaceAll(BYTE_ORDER_MARK, BYTE_ORDER_MARK_ESCAPE)
