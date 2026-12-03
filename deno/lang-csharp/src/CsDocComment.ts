import type { Stringable } from '@skmtc/core/Stringable'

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
 * /// <remarks>
 * /// A pet has one owner.
 * /// </remarks>
 * ```
 *
 * The summary is the short text that an editor shows with the name. The
 * remarks are the longer text. Each is a string or a producer, which is
 * read when the comment renders. Text that is `undefined` or empty renders
 * nothing, so a declaration with no description has no empty comment
 * above it.
 *
 * The comment is XML, so `&`, `<` and `>` are written as entities. A NUL
 * is left out: the compiler refuses one in a source file.
 */
export class CsDocComment {
  summary: CsDocElement
  remarks: CsDocElement

  constructor(summary: Stringable | undefined, remarks?: Stringable) {
    this.summary = new CsDocElement({ tag: 'summary', text: summary })
    this.remarks = new CsDocElement({ tag: 'remarks', text: remarks })
  }

  toString(): string {
    return `${this.summary}${this.remarks}`
  }
}

/** Constructor arguments for {@link CsDocElement}. */
export type CsDocElementArgs = {
  /** The name of the XML element: `summary`, `remarks`. */
  tag: string
  text: Stringable | undefined
}

/**
 * One element of a documentation comment, with a line break after it:
 *
 * ```csharp
 * /// <summary>
 * /// A pet in the store.
 * /// </summary>
 * ```
 *
 * Text that is `undefined` or empty renders nothing.
 */
export class CsDocElement {
  tag: string
  text: Stringable | undefined

  constructor({ tag, text }: CsDocElementArgs) {
    this.tag = tag
    this.text = text
  }

  toString(): string {
    const text = `${this.text ?? ''}`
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

    return `/// <${this.tag}>
${lines.join('\n')}
/// </${this.tag}>
`
  }
}
