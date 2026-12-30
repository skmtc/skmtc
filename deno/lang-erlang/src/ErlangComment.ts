import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'


/**
 * One line of a comment: `%% The id of the order.`, or `%%` for a line
 * with no text. The indent at the start of a line stays, so a nested list
 * or a code block keeps its shape.
 */
export class ErlangCommentLine {
  text: string

  constructor(line: string) {
    this.text = line.trimEnd()
  }

  toString(): string {
    return this.text.trim() === '' ? '%%' : `%% ${this.text}`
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
 * Text that is `nothing` or empty renders nothing. The description of a
 * type or a function is not a comment: it is a `-doc` attribute
 * ({@link import('@/src/ErlangDoc.ts').ErlangDoc}).
 */
export class ErlangComment {
  text: string
  lines: List<ErlangCommentLine>

  constructor(text: Maybe<Stringable>) {
    this.text = `${text}`.trim()

    this.lines = new List(
      this.text.split(/\r?\n/).map((line) => new ErlangCommentLine(line)), '\n',
    )
  }

  toString(): string {
    return this.text === '' ? '' : `${this.lines}\n`
  }
}
