/**
 * The docstring of a module, a class or a function: `"""text"""`.
 *
 * With no text it renders nothing, so a producer always holds one and its
 * template has one place for it. The line that an absent docstring leaves
 * is empty, which Python accepts.
 *
 * A backslash and a `"""` in the text are escaped, so text from the
 * document cannot end the literal.
 */
export class PyDocstring {
  text: string | undefined

  constructor(text: string | undefined | null) {
    this.text = text ?? undefined
  }

  toString(): string {
    if (this.text === undefined) {
      return ''
    }

    const escaped = this.text
      .replaceAll('\\', '\\\\')
      .replaceAll('"""', '\\"\\"\\"')
      .replace(/"$/, '\\"')

    return `"""${escaped}"""`
  }
}
