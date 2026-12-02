/**
 * A string of the document where code reads it, in single quotes:
 * `'application/json'`. It keeps the text, and writes the literal when it
 * renders.
 *
 * PHP reads two escapes in a single-quoted string: one for a backslash and
 * one for the quote. Every other character is itself, so a `$`, a brace or
 * a line break of the document is never read as code.
 *
 * Half of a surrogate pair is not a character, and a file in UTF-8 cannot
 * hold it. It becomes U+FFFD, the replacement character.
 */
export class PhpString {
  value: string

  constructor(value: string) {
    this.value = value
  }

  toString(): string {
    return `'${this.value.toWellFormed().replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
  }
}
