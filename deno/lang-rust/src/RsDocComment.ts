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

    return text === '' ? '' : `${RsList.toLines(new RsDocLines(text).lines)}\n`
  }
}

/** A line that opens or closes a code block: three or more backticks or tildes, and what follows them. */
const FENCE = /^(`{3,}|~{3,})/

/** The lines that are read so far, and whether a code block is open after them. */
type RsDocLinesState = { lines: (RsDocLine | RsDocFenceStart)[]; open: boolean }

/**
 * The lines of a description, with each code block that it has.
 *
 * A fence opens a code block when none is open, and closes the one that
 * is open. The line that opens a block is a {@link RsDocFenceStart}, and
 * every other line is a {@link RsDocLine}.
 */
export class RsDocLines {
  lines: (RsDocLine | RsDocFenceStart)[]

  constructor(text: string) {
    this.lines = text.split(LINE_BREAK).reduce<RsDocLinesState>(
      ({ lines, open }, line) => {
        const isFence = FENCE.test(line.trim())

        return {
          lines: [...lines, isFence && !open ? new RsDocFenceStart(line) : new RsDocLine(line)],
          // A fence changes the state, and any other line keeps it.
          open: isFence !== open
        }
      },
      { lines: [], open: false }
    ).lines
  }
}

/** A fence with nothing after it: the block names no language. */
const BARE_FENCE = /^(`{3,}|~{3,})$/

/**
 * The line that opens a code block of a description.
 *
 * `rustdoc` reads a block with no language as Rust code, and `cargo test`
 * compiles it as a doc test. A block of a description is JSON or a shell
 * command, so a block with no language gets the language `text`. A block
 * that names its language stays as it is.
 *
 * ````rust
 * /// ```text
 * ````
 */
export class RsDocFenceStart {
  fence: string
  hasLanguage: boolean

  constructor(text: string) {
    this.fence = text.trim()
    this.hasLanguage = !BARE_FENCE.test(this.fence)
  }

  toString(): string {
    return this.hasLanguage ? `/// ${this.fence}` : `/// ${this.fence}text`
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
