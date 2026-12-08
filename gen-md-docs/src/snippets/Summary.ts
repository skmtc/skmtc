import { SnippetBase } from '@skmtc/core/SnippetBase'
import type { GenerateContextType } from '@skmtc/core/generate'
import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import { Description, Heading } from '@skmtc/gen-md-types'

type SummaryArgs = {
  context: GenerateContextType
  /** The summary, trimmed; `undefined` when there is none. */
  summary: Maybe<string>
  /** The description, trimmed; `undefined` when there is none. */
  description: Maybe<string>
}

/**
 * An operation's summary as its `#` heading, then its description — the
 * Markdown counterpart of the docs viewer's `Summary`. Each block is written
 * only when the operation has it.
 */
export class Summary extends SnippetBase {
  blocks: List<Heading | Description>

  constructor({ context, summary, description }: SummaryArgs) {
    super({ context })

    this.blocks = new List<Heading | Description>(
      [
        summary.map(text => new Heading({ context, level: 1, text })),
        description.map(description => new Description({ context, description }))
      ],
      '\n\n'
    )
  }

  override toString(): string {
    return `${this.blocks}`
  }
}
