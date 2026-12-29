import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/**
 * A doc comment above a declaration, a field or a function, with a line
 * break after it.
 *
 * ```blood
 * /// A cake that the shop sells.
 * ///
 * /// It has at least one layer.
 * ```
 *
 * Text that is `nothing` or empty renders nothing.
 */
export class BloodDocComment {
  text: Stringable | Maybe<Stringable>

  constructor(text: Stringable | Maybe<Stringable>) {
    this.text = text
  }

  toString(): string {
    const text = `${this.text}`.toWellFormed().replaceAll('\0', '').trim()

    if (text === '') {
      return ''
    }

    const lines = text
      .split(/\r\n|\r|\n/)
      .map(line => `///${line.trim() === '' ? '' : ` ${line.trimEnd()}`}`)

    return `${lines.join('\n')}\n`
  }
}
