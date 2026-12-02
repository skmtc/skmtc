/**
 * A string of the document as a PHP string literal, in single quotes.
 *
 * PHP reads two escapes in a single-quoted string: one for a backslash and
 * one for the quote. Every other character is itself, so a `$`, a brace or
 * a line break of the document is never read as code.
 *
 * Half of a surrogate pair is not a character, and a file in UTF-8 cannot
 * hold it. It becomes U+FFFD, the replacement character.
 */
export const toStringLiteral = (value: string): string =>
  `'${value.toWellFormed().replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
