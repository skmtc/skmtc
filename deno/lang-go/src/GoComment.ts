/**
 * A comment above a declaration or a field, with a line break after it.
 *
 * ```go
 * // A pet in the store.
 * //
 * // It has an owner.
 * ```
 *
 * Text that is `undefined` or empty renders nothing, so a declaration with
 * no description has no empty comment above it.
 *
 * Go refuses a NUL and a byte order mark (U+FEFF) anywhere in a source
 * file, in a comment too. Text pasted from other documents brings them
 * into a description, so both are left out.
 */
export class GoComment {
  text: string | undefined

  constructor(text: string | undefined) {
    this.text = text
  }

  toString(): string {
    if (this.text === undefined || this.text.trim() === '') {
      return ''
    }

    const lines = this.text
      .replaceAll(/[\0\uFEFF]/g, '')
      .trim()
      .split(/\r?\n/)
      .map(line => `//${line.trim() === '' ? '' : ` ${line.trimEnd()}`}`)

    return `${lines.join('\n')}\n`
  }
}
