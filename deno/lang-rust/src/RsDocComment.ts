import { RsList } from '@/src/RsList.ts'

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
 * Text that is `undefined` or empty renders nothing, so a declaration with
 * no description has no empty comment above it.
 */
export class RsDocComment {
  lines: RsList<RsDocLine>

  constructor(text: string | undefined) {
    const trimmed = (text ?? '').trim()

    this.lines = RsList.toLines(
      trimmed === '' ? [] : trimmed.split(/\r\n|\r|\n/).map(line => new RsDocLine(line))
    )
  }

  toString(): string {
    return this.lines.values.length === 0 ? '' : `${this.lines}\n`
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
