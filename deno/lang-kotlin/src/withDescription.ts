import type { Stringable } from '@skmtc/core'
import { type Maybe, nothing } from '@skmtc/core/Nothing'

/**
 * Arguments for {@link withDescription}.
 */
export type WithDescriptionArgs = {
  /** The text of the KDoc comment, or `nothing` for no comment. */
  description: Maybe<Stringable>
}

/**
 * Wraps a value with a KDoc comment when a description is provided —
 * Kotlin's block-comment syntax is identical to JSDoc, so this mirrors
 * the lang-typescript helper.
 *
 * A multi-line description renders as a block with ` * ` margins —
 * the inline form would leave continuation lines without a comment
 * margin, so a formatter eats a content-leading `*` as decoration and
 * intra-line indentation is lost.
 */
export const withDescription = (
  value: Stringable,
  { description }: WithDescriptionArgs
): string => {
  const comment = description
    .map(text => `${text}`)
    .map(text => (text === '' ? nothing : new KtDocComment(text)))

  return `${comment}${value}`
}

/** A KDoc comment, with the line break after it. */
class KtDocComment {
  text: string

  constructor(text: string) {
    this.text = text
  }

  toString(): string {
    if (!this.text.includes('\n')) {
      return `/** ${this.text} */\n`
    }

    const lines = this.text
      .split('\n')
      .map(line => (line === '' ? ' *' : ` * ${line}`))
      .join('\n')

    return `/**\n${lines}\n */\n`
  }
}
