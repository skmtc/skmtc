import type { Stringable } from '@skmtc/core'
import { PyIndented } from '@/src/PyIndented.ts'
import { PyList } from '@/src/PyList.ts'

/** Constructor options for {@link PyBody}. */
export type PyBodyOptions = {
  /**
   * The text between two statements. `'\n'` (the default) for the fields
   * of a class and the statements of a function. `'\n\n'` for the methods
   * of a class.
   */
  separator?: string
}

/**
 * The body of a `class` or of a `def`: its statements, indented one level.
 *
 * Python does not accept an empty block, so a body with no statements
 * renders `pass`.
 *
 * The body reads `statements` when it renders, not when it is built. An
 * Index gets its members after its constructor runs: give the body the
 * Index's `definitions` array, and each member that arrives is in the
 * class.
 *
 * @example
 * ```typescript
 * this.body = new PyBody(this.definitions, { separator: '\n\n' })
 * ```
 */
export class PyBody {
  statements: Stringable[]
  separator: string

  constructor(statements: Stringable[], { separator = '\n' }: PyBodyOptions = {}) {
    this.statements = statements
    this.separator = separator
  }

  toString(): string {
    const statements = this.statements.length === 0 ? ['pass'] : this.statements

    return `${new PyIndented(new PyList(statements, { separator: this.separator }))}`
  }
}
