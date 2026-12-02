/**
 * A documentation comment above a declaration or a field, with a line
 * break after it.
 *
 * ```scala
 * /** A pet in the store.
 *   *
 *   * It has an owner.
 *   *\/
 * ```
 *
 * Text that is `undefined` or empty renders nothing, so a declaration with
 * no description has no empty comment above it.
 *
 * A comment of Scala can hold another one: `/*` in the text would open a
 * comment that nothing closes, and `*\/` would close this one. Both are
 * written with the HTML code of the slash, which the documentation tool
 * shows as a slash.
 */
export class ScalaDoc {
  text: string | undefined

  constructor(text: string | undefined) {
    this.text = text
  }

  toString(): string {
    const lines = (this.text ?? '')
      .replaceAll('*/', '*&#47;')
      .replaceAll('/*', '&#47;*')
      .trim()
      .split(/\r?\n/)
      .map(line => line.trimEnd())

    const [first, ...rest] = lines

    if (first === '') {
      return ''
    }

    return rest.length === 0
      ? `/** ${first} */\n`
      : `/** ${first}\n${rest.map(line => (line === '' ? '  *' : `  * ${line}`)).join('\n')}\n  */\n`
  }
}
