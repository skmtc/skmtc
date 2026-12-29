import { List } from '@skmtc/core/List'
import { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core'
import { PyDocstring } from '@/src/PyDocstring.ts'
import { PyIndented } from '@/src/PyIndented.ts'

/** Constructor options for {@link PyBody}. */
export type PyBodyOptions = {
  /** The text of the docstring: the first statement of the body. */
  description?: string
  /**
   * The text between two statements. `'\n'` (the default) for the fields
   * of a class and the statements of a function. `'\n\n'` for the methods
   * of a class.
   */
  separator?: string
}

/**
 * The body of a `class` or of a `def`: its docstring and its statements,
 * indented one level.
 *
 * Python does not accept an empty block, so a body with no docstring and
 * no statements renders `pass`. A statement that is a `Nothing`
 * is absent.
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
  docstring: PyDocstring | undefined
  statements: (Stringable | Maybe<Stringable>)[]
  separator: string

  constructor(
    statements: (Stringable | Maybe<Stringable>)[],
    { description, separator = '\n' }: PyBodyOptions = {}
  ) {
    this.docstring = description === undefined ? undefined : new PyDocstring(description)
    this.statements = statements
    this.separator = separator
  }

  toString(): string {
    const statements = new List([Maybe.fromUndefined(this.docstring), ...this.statements], this.separator)

    return `${new PyIndented(statements.isNothing() ? 'pass' : statements)}`
  }
}
