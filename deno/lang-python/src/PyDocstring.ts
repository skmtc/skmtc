import { isNothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core'

/**
 * The docstring of a module, a class or a function: `"""text"""`.
 *
 * A producer whose text can be absent holds a `Maybe<PyDocstring>`, so its
 * template has one place for it. The line that an absent docstring leaves
 * is empty, which Python accepts. A docstring whose text is a producer that
 * is nothing is absent too: a `List` leaves it out.
 *
 * A backslash, a `"""` and a last `"` in the text are escaped, so text from
 * the document cannot end the literal.
 */
export class PyDocstring {
  text: Stringable

  constructor(text: Stringable) {
    this.text = text
  }

  /** Whether there is no text to write. An empty string is a text. */
  isNothing(): boolean {
    return isNothing(this.text)
  }

  toString(): string {
    // The last quote first: after it, no `"""` can stand at the end, so
    // the two rules never escape one quote twice.
    const escaped = `${this.text}`
      .replaceAll('\\', '\\\\')
      .replace(/"$/, '\\"')
      .replaceAll('"""', '\\"\\"\\"')

    return `"""${escaped}"""`
  }
}
