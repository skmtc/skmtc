import type { Stringable } from '@skmtc/core/Stringable'

/** Options for {@link ScalaIndented}. */
export type ScalaIndentedOptions = {
  /** How many levels deeper the content is. Defaults to 1. */
  levels?: number
}

/**
 * Content some levels deeper: each line that is not empty gets two spaces
 * for each level, which is what `scalafmt` writes.
 *
 * Scala 3 reads the indentation of a line as the block it belongs to. A
 * producer renders its own lines from column 0, and the producer that
 * holds it indents them, so blocks nest to any depth.
 */
export class ScalaIndented {
  content: Stringable
  levels: number

  constructor(content: Stringable, { levels = 1 }: ScalaIndentedOptions = {}) {
    this.content = content
    this.levels = levels
  }

  toString(): string {
    const indent = '  '.repeat(this.levels)

    return `${this.content}`
      .split('\n')
      .map((line) => (line === '' ? '' : `${indent}${line}`))
      .join('\n')
  }
}
