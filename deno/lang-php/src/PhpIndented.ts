import type { Stringable } from '@skmtc/core/Stringable'

/** One level of indentation: four spaces, as PSR-12 writes. */
const INDENT = '    '

/**
 * Content one level deeper: each line that is not empty gets four spaces.
 *
 * A producer renders its own lines from column 0, and the producer that
 * holds it indents them, so blocks nest to any depth.
 */
export class PhpIndented {
  content: Stringable

  constructor(content: Stringable) {
    this.content = content
  }

  toString(): string {
    return `${this.content}`
      .split('\n')
      .map((line) => (line === '' ? '' : `${INDENT}${line}`))
      .join('\n')
  }
}
