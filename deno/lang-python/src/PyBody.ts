import type { Stringable } from '@skmtc/core'
import { PyDocstring } from '@/src/PyDocstring.ts'
import { PyIndented } from '@/src/PyIndented.ts'
import { PyList, type PyListItem } from '@/src/PyList.ts'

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
 * no statements renders `pass`. A statement that is `undefined` or `null`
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
  statements: PyListItem<Stringable>[]
  separator: string

  constructor(
    statements: PyListItem<Stringable>[],
    { description, separator = '\n' }: PyBodyOptions = {}
  ) {
    this.docstring = description === undefined ? undefined : new PyDocstring(description)
    this.statements = statements
    this.separator = separator
  }

  toString(): string {
    const statements = new PyList([this.docstring, ...this.statements], {
      separator: this.separator
    })

    return `${new PyIndented(statements.values.length === 0 ? 'pass' : statements)}`
  }
}
