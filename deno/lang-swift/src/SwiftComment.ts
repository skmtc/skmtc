import type { Stringable } from '@skmtc/core/Stringable'

/**
 * A documentation comment above a declaration or a member, with a line
 * break after it.
 *
 * ```swift
 * /// A pet in the store.
 * ///
 * /// It has an owner.
 * ```
 *
 * Xcode and DocC read a comment of three slashes as the documentation of
 * the declaration below it. The text is a string or a producer, and it is
 * read when the comment renders. Text that is `undefined` or empty renders
 * nothing, so a declaration with no description has no empty comment
 * above it. A NUL is left out: Swift refuses one in a source file.
 */
export class SwiftComment {
  text: Stringable | undefined

  constructor(text: Stringable | undefined) {
    this.text = text
  }

  toString(): string {
    const text = String(this.text ?? '').replaceAll('\0', '').trim()

    if (text === '') {
      return ''
    }

    const lines = text
      .split(/\r?\n/)
      .map(line => `///${line.trim() === '' ? '' : ` ${line.trimEnd()}`}`)

    return `${lines.join('\n')}\n`
  }
}
