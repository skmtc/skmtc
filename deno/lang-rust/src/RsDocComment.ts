import type { Stringable } from '@skmtc/core/Stringable'
import { RsList } from '@/src/RsList.ts'

/** The break between two lines of a description. */
const LINE_BREAK = /\r\n|\r|\n/

/**
 * A doc comment above a declaration, a field or a variant, with a line
 * break after it.
 *
 * ```rust
 * /// A pet in the store.
 * ///
 * /// It has an owner.
 * ```
 *
 * The text is a string or a producer, which the comment reads when it
 * renders. Text that is `undefined` or empty renders nothing, so a
 * declaration with no description has no empty comment above it.
 */
export class RsDocComment {
  text: Stringable | undefined

  constructor(text: Stringable | undefined) {
    this.text = text
  }

  toString(): string {
    const text = `${this.text ?? ''}`.trim()

    return text === ''
      ? ''
      : `${RsList.toLines(text.split(LINE_BREAK).map(line => new RsDocLine(line)))}\n`
  }
}

/**
 * One line of a doc comment: `/// text`, or `///` for an empty line.
 *
 * `rustdoc` reads a doc comment as Markdown, and reads a line that starts
 * with four spaces as Rust code that `cargo test` compiles. A description
 * is not Rust code, so the line starts at its first character.
 */
export class RsDocLine {
  text: string

  constructor(text: string) {
    this.text = text.trim()
  }

  toString(): string {
    return this.text === '' ? '///' : `/// ${this.text}`
  }
}
