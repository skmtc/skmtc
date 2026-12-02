import { ErlangList } from '@/src/ErlangList.ts'

/** One line of a comment: `%% The id of the order.`, or `%%` for a line with no text. */
export class ErlangCommentLine {
  text: string

  constructor(line: string) {
    this.text = line.trim()
  }

  toString(): string {
    return this.text === '' ? '%%' : `%% ${this.text}`
  }
}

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
  text: string
  lines: ErlangList<ErlangCommentLine>

  constructor(text: string | undefined) {
    this.text = (text ?? '').trim()

    this.lines = ErlangList.toLines(
      this.text.split(/\r?\n/).map((line) => new ErlangCommentLine(line)),
    )
  }

  toString(): string {
    return this.text === '' ? '' : `${this.lines}\n`
  }
}
