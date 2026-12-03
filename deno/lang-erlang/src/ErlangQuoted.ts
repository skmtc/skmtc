/** The escapes that Erlang has a short form for. */
const SHORT_ESCAPES: ReadonlyMap<string, string> = new Map([
  ['\\', '\\\\'],
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\t', '\\t'],
])

/** A backslash, a quote of either kind, and each control character. */
// deno-lint-ignore no-control-regex
const NEEDS_ESCAPE = /[\\"'\u0000-\u001f\u007f]/g

/** Constructor arguments for {@link ErlangQuoted}. */
export type ErlangQuotedArgs = {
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
export class ErlangQuoted {
  text: string
  quote: '"' | "'"

  constructor({ text, quote }: ErlangQuotedArgs) {
    this.text = text
    this.quote = quote
  }

  toString(): string {
    const escaped = this.text.toWellFormed().replaceAll(NEEDS_ESCAPE, (character) => {
      if (character === '"' || character === "'") {
        return character === this.quote ? `\\${character}` : character
      }

      return SHORT_ESCAPES.get(character) ?? `\\x{${character.charCodeAt(0).toString(16)}}`
    })

    return `${this.quote}${escaped}${this.quote}`
  }
}
