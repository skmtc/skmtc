import type { Stringable } from '@skmtc/core/Stringable'
import { RubyList } from '@/src/RubyList.ts'

/**
 * A comment above a declaration, a method or a constant, with a line
 * break after it.
 *
 * ```ruby
 * # A pet in the store.
 * #
 * # It has an owner.
 * ```
 *
 * Text that is `undefined` or empty renders nothing, so a declaration
 * with no description has no empty comment above it.
 *
 * Ruby refuses a NUL in a source file, and reads `=begin` and `=end` at
 * the start of a line only outside a `#` comment, so a description cannot
 * end the comment. A NUL and a byte order mark (U+FEFF) are left out.
 */
export class RubyComment {
  text: Stringable | undefined

  constructor(text: Stringable | undefined) {
    this.text = text
  }

  toString(): string {
    const text = `${this.text ?? ''}`.replaceAll(/[\0﻿]/g, '').trim()

    if (text === '') {
      return ''
    }

    const lines = RubyList.toLines(
      text.split(/\r\n|\r|\n/).map(line => (line.trim() === '' ? '#' : `# ${line.trimEnd()}`))
    )

    return `${lines}\n`
  }
}
