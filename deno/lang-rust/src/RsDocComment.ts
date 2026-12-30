import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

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
 * renders. Text that is `nothing` or empty renders nothing, so a
 * declaration with no description has no empty comment above it.
 */
export class RsDocComment {
  text: Maybe<Stringable>

  constructor(text: Maybe<Stringable>) {
    this.text = text
  }

  toString(): string {
    const text = `${this.text}`.trim()

    return text === '' ? '' : `${new RsDocLines(text)}\n`
  }
}

/** A line that opens a code block: three or more backticks or tildes, and the info string after them. */
const FENCE = /^(`{3,}|~{3,})(.*)$/

/** A line that closes a code block: backticks or tildes, and nothing after them. */
const CLOSING_FENCE = /^(`{3,}|~{3,})$/

/** The lines that are read so far, and the fence of the code block that is open after them. */
type RsDocLinesState = { lines: (RsDocLine | RsDocFenceStart)[]; open: string | undefined }

/**
 * The lines of a description, with each code block that it has.
 *
 * A fence opens a code block when none is open. As in CommonMark, only a
 * fence of the same character, at least as long and with no info string
 * closes it, so a shorter fence inside a block is text of the block. The
 * line that opens a block is a {@link RsDocFenceStart}, and every other
 * line is a {@link RsDocLine}.
 */
export class RsDocLines {
  lines: List<RsDocLine | RsDocFenceStart>

  constructor(text: string) {
    const { lines } = text.split(LINE_BREAK).reduce<RsDocLinesState>(
      ({ lines, open }, line) => {
        const fence = FENCE.exec(line.trim())?.[1]
        const closes = open !== undefined && line.trim().startsWith(open) && CLOSING_FENCE.test(line.trim())

        if (open === undefined && fence !== undefined) {
          return { lines: [...lines, new RsDocFenceStart(line)], open: fence }
        }

        return { lines: [...lines, new RsDocLine(line)], open: closes ? undefined : open }
      },
      { lines: [], open: undefined }
    )

    this.lines = new List(lines, '\n')
  }

  toString(): string {
    return `${this.lines}`
  }
}

/**
 * A word of an info string that `rustdoc` reads as a Rust block: `rust`,
 * or an attribute of a doc test.
 */
const RUSTDOC_WORD =
  /^(rust|ignore(-.+)?|no_run|should_panic|compile_fail|test_harness|standalone_crate|edition\d{4})$/

/**
 * The line that opens a code block of a description.
 *
 * `rustdoc` reads a block with no language as Rust code. It also reads a
 * block as Rust code when one word of its info string is `rust` or an
 * attribute of a doc test (`no_run`, `should_panic`, `edition2021`), and
 * it ignores the other words (`rust,json`). `cargo test` compiles each
 * such block as a doc test of the crate. A block of a description is
 * JSON, a shell command, or Rust for another crate, so such a block gets
 * the language `text`. A block with no rustdoc word stays as it is.
 *
 * ````rust
 * /// ```text
 * ````
 */
export class RsDocFenceStart {
  /** The backticks or tildes of the fence. */
  fence: string
  /** The info string after the fence, or `text` for a block that rustdoc compiles. */
  language: string

  constructor(text: string) {
    const [, fence = '', info = ''] = FENCE.exec(text.trim()) ?? []
    const words = info.split(/[\s,]+/).filter((word) => word !== '')

    this.fence = fence
    this.language = words.length === 0 || words.some((word) => RUSTDOC_WORD.test(word)) ? 'text' : info.trim()
  }

  toString(): string {
    return `/// ${this.fence}${this.language}`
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
