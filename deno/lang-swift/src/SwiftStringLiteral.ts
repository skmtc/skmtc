/** An escape of JSON, as one match: the backslash and what follows it. */
const JSON_ESCAPE = /\\(u[0-9a-fA-F]{4}|.)/g

/** The two escapes of JSON that Swift does not read, as Swift writes them. */
const swiftEscapes: ReadonlyMap<string, string> = new Map([
  ['b', '\\u{8}'],
  ['f', '\\u{c}']
])

/**
 * A string of the document as a Swift string literal, in double quotes:
 * `"in_progress"`. It is a producer: the literal is written when it renders.
 *
 * A JSON string is almost a Swift string: both write a quote, a backslash,
 * a line break and a tab with the same escape. Three things differ:
 *
 * - JSON writes a control character as `\u001f`, and Swift as `\u{1f}`;
 * - Swift has no `\b` and no `\f`;
 * - half of a surrogate pair is not a character. It becomes U+FFFD, the
 *   replacement character.
 *
 * A `\(` of the document is not an interpolation: its backslash is
 * written as two.
 */
export class SwiftStringLiteral {
  value: string

  constructor(value: string) {
    this.value = value
  }

  toString(): string {
    return JSON.stringify(this.value.toWellFormed()).replaceAll(JSON_ESCAPE, (escape, body: string) =>
      body.length === 5
        ? `\\u{${body.slice(1).replace(/^0+(?=.)/, '')}}`
        : swiftEscapes.get(body) ?? escape
    )
  }
}
