/** The escapes that Erlang has a short form for. */
const SHORT_ESCAPES: ReadonlyMap<string, string> = new Map([
  ['\\', '\\\\'],
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\t', '\\t']
])

/** A backslash, a quote of either kind, and each control character. */
// deno-lint-ignore no-control-regex
const NEEDS_ESCAPE = /[\\"'\u0000-\u001f\u007f]/g

/** Arguments for {@link toQuoted}. */
export type ToQuotedArgs = {
  text: string
  /** The quote around the text: `"` for a string, `'` for an atom. */
  quote: '"' | "'"
}

/**
 * Text between quotes, as Erlang reads it back: a string (`"…"`) or a
 * quoted atom (`'…'`).
 *
 * A backslash and the quote of the literal get a backslash. A control
 * character is `\n`, `\r`, `\t` or `\x{…}` with its code. The other quote
 * is written as it is. Half of a surrogate pair is not a character, and
 * becomes U+FFFD: the Erlang compiler refuses it in a source file.
 */
export const toQuoted = ({ text, quote }: ToQuotedArgs): string => {
  const escaped = text.toWellFormed().replaceAll(NEEDS_ESCAPE, character => {
    if (character === '"' || character === "'") {
      return character === quote ? `\\${character}` : character
    }

    return SHORT_ESCAPES.get(character) ?? `\\x{${character.charCodeAt(0).toString(16)}}`
  })

  return `${quote}${escaped}${quote}`
}
