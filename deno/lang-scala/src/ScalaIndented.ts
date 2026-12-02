import type { Stringable } from '@skmtc/core/dsl'

/**
 * Content one level deeper: each line that is not empty gets two spaces,
 * which is what `scalafmt` writes.
 *
 * Scala 3 reads the indentation of a line as the block it belongs to. A
 * producer renders its own lines from column 0, and the producer that
 * holds it indents them, so blocks nest to any depth.
 */
export class ScalaIndented {
  content: Stringable

  constructor(content: Stringable) {
    this.content = content
  }

  toString(): string {
    return `${this.content}`
      .split('\n')
      .map(line => (line === '' ? '' : `  ${line}`))
      .join('\n')
  }
}
