/**
 * A comment above a field or an expression, with a line break after it.
 *
 * ```erlang
 * %% The id of the order.
 * %%
 * %% It never changes.
 * ```
 *
 * Text that is `undefined` or empty renders nothing. The description of a
 * type or a function is not a comment: it is a `-doc` attribute
 * ({@link import('@/src/ErlangDoc.ts').ErlangDoc}).
 */
export class ErlangComment {
  text: string | undefined

  constructor(text: string | undefined) {
    this.text = text
  }

  toString(): string {
    const text = (this.text ?? '').trim()

    if (text === '') {
      return ''
    }

    const lines = text
      .split(/\r?\n/)
      .map((line) => `%%${line.trim() === '' ? '' : ` ${line.trimEnd()}`}`)

    return `${lines.join('\n')}\n`
  }
}
