import { type Maybe, Nothing, nothing } from '@skmtc/core'

/** Arguments for {@link CliProse}. */
type CliProseArgs = {
  /** A text of the document, of a setting or of an extension, as written. */
  text: Maybe<string> | undefined
}

/**
 * A text as the CLI's help shows it: trimmed, or `nothing` when there is no
 * text or only whitespace. Each producer that shows a text reads it through
 * this class, so no producer tests for `''`.
 */
export class CliProse {
  text: Maybe<string>

  constructor({ text }: CliProseArgs) {
    const trimmed = text === undefined || Nothing.is(text) ? '' : text.trim()

    this.text = trimmed === '' ? nothing : trimmed
  }
}
