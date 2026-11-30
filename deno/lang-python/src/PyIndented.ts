import type { Stringable } from '@skmtc/core'

/** One level of indentation: four spaces (PEP 8). */
const INDENT = '    '

/**
 * Content that renders one level deeper.
 *
 * In Python, indentation is syntax: the lines of a block are the lines
 * that are indented under its header. This class is the one place that
 * writes that indentation. A producer renders its own lines from column 0,
 * and the producer that holds it puts it in a `PyIndented` (or a
 * {@link import('@/src/PyBody.ts').PyBody}) to make it a part of a block.
 * Blocks nest, so the indentation of a line is the number of blocks around
 * it.
 *
 * An empty line stays empty.
 */
export class PyIndented {
  content: Stringable

  constructor(content: Stringable) {
    this.content = content
  }

  toString(): string {
    return `${this.content}`
      .split('\n')
      .map(line => (line === '' ? '' : `${INDENT}${line}`))
      .join('\n')
  }
}
