/**
 * A doc comment above a declaration, a field or a function, with a line
 * break after it.
 *
 * ```blood
 * /// A cake that the shop sells.
 * ///
 * /// It has at least one layer.
 * ```
 *
 * Text that is `undefined` or empty renders nothing.
 */
export class BloodDocComment {
  text: string | undefined

  constructor(text: string | undefined) {
    this.text = text
  }

  toString(): string {
    const text = (this.text ?? '').toWellFormed().replaceAll('\0', '').trim()

    if (text === '') {
      return ''
    }

    const lines = text
      .split(/\r\n|\r|\n/)
      .map(line => `///${line.trim() === '' ? '' : ` ${line.trimEnd()}`}`)

    return `${lines.join('\n')}\n`
  }
}
