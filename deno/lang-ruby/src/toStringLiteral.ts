/** The byte order mark, U+FEFF. It is made here so that this file does not hold one. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff)

/** The six characters of the escape that Ruby reads as U+FEFF. */
const BYTE_ORDER_MARK_ESCAPE = `${String.fromCharCode(0x5c)}uFEFF`

/** The two characters that Ruby reads as `#` in a string in double quotes. */
const HASH_ESCAPE = `${String.fromCharCode(0x5c)}#`

/**
 * A string of the document as a Ruby string literal, in double quotes.
 *
 * A JSON string is a Ruby string in double quotes: each escape that JSON
 * writes (for a quote, a backslash, a line break, a control character)
 * is one that Ruby reads. Three things need more:
 *
 * - `#` starts an interpolation before `{`, `$` and `@`. Every `#` is
 *   written as its escape, so no text of the document runs as code;
 * - half of a surrogate pair is not a character, and Ruby refuses it in a
 *   file in UTF-8. It becomes U+FFFD, the replacement character;
 * - U+FEFF, the byte order mark, is written as its escape, so that no
 *   tool reads it as the start of a file.
 */
export const toStringLiteral = (value: string): string =>
  JSON.stringify(value.toWellFormed())
    .replaceAll('#', HASH_ESCAPE)
    .replaceAll(BYTE_ORDER_MARK, BYTE_ORDER_MARK_ESCAPE)
