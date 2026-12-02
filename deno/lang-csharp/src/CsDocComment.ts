/** Each mark that ends a line in C#. A comment ends at the first one. */
const LINE_END = /\r\n|[\n\r\u0085\u2028\u2029]/

/**
 * A documentation comment above a declaration or a member, with a line
 * break after it.
 *
 * ```csharp
 * /// <summary>
 * /// A pet in the store.
 * /// </summary>
 * ```
 *
 * Text that is `undefined` or empty renders nothing, so a declaration with
 * no description has no empty comment above it.
 *
 * The comment is XML, so `&`, `<` and `>` are written as entities. A NUL
 * is left out: the compiler refuses one in a source file.
 */
export class CsDocComment {
  text: string | undefined

  constructor(text: string | undefined) {
    this.text = text
  }

  toString(): string {
    const text = (this.text ?? '')
      .replaceAll('\0', '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .trim()

    if (text === '') {
      return ''
    }

    const lines = text
      .split(LINE_END)
      .map(line => `///${line.trim() === '' ? '' : ` ${line.trimEnd()}`}`)

    return `/// <summary>
${lines.join('\n')}
/// </summary>
`
  }
}
