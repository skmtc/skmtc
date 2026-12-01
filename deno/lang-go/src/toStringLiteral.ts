/**
 * A string of the document as a Go string literal, in double quotes.
 *
 * A JSON string is a Go interpreted string: each escape that JSON writes
 * (`\"`, `\\`, `\n`, ` `) is one that Go reads. Two characters need
 * more, because Go refuses them in a source file:
 *
 * - half of a surrogate pair, which is not a character. It becomes
 *   U+FFFD, the replacement character;
 * - U+FEFF, the byte order mark, which Go allows at the start of a file
 *   only. It is written as the escape `﻿`.
 */
export const toStringLiteral = (value: string): string =>
  JSON.stringify(value.toWellFormed()).replaceAll('﻿', '\\ufeff')
