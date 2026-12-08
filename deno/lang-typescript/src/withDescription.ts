import { type Modifiers, nothing, type Stringable } from '@skmtc/core'

/**
 * Prepends a value with a multi-line JSDoc comment when a description is
 * provided; returns the value unchanged otherwise. Each line of the
 * description becomes a ` * ` gutter line, so an already-wrapped
 * description renders as multiple comment lines.
 *
 * @example
 * ```typescript
 * withDescription('export const API_URL = "...";', { description: 'Base URL' })
 * // /**
 * //  * Base URL
 * //  *\/
 * // export const API_URL = "...";
 * ```
 */
export const withDescription = (value: Stringable, { description = nothing }: Modifiers): string => {
  const comment = description.map(text => (text === '' ? nothing : new DocComment({ text })))

  return `${comment}${value}`
}

type DocCommentArgs = {
  text: string
}

/** A JSDoc comment, with the line break after it. */
class DocComment {
  lines: string

  constructor({ text }: DocCommentArgs) {
    // A `*/` in the text would end the comment early and break the file. A
    // `\r\n` or `\r` line break becomes `\n`, so the output has one kind of
    // line ending and no line keeps a `\r` before its end.
    this.lines = text
      .replaceAll('*/', '*\\/')
      .split(/\r\n|\r|\n/)
      // A blank line gets no trailing space: an editor that trims it on save
      // would otherwise change a generated file.
      .map(line => (line === '' ? ' *' : ` * ${line}`))
      .join('\n')
  }

  toString(): string {
    return `/**\n${this.lines}\n */\n`
  }
}
