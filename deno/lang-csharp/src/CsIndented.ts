import type { Stringable } from '@skmtc/core/Stringable'

/**
 * Content one level deeper: each line that is not empty gets four spaces,
 * which is what `dotnet format` writes.
 *
 * A producer renders its own lines from column 0, and the producer that
 * holds it indents them, so blocks nest to any depth.
 */
export class CsIndented {
  content: Stringable

  constructor(content: Stringable) {
    this.content = content
  }

  toString(): string {
    return `${this.content}`
      .split('\n')
      .map(line => (line === '' ? '' : `    ${line}`))
      .join('\n')
  }
}
