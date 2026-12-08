import { List, Nothing, nothing, SnippetBase, type GenerateContextType, type Maybe } from '@skmtc/core'
import { Description } from './Description.ts'
import { Heading } from './Heading.ts'

type SummaryArgs = {
  context: GenerateContextType
  /** The heading and the description: at least one is present. */
  blocks: List<Heading | Description>
}

type SummaryFromArgs = {
  context: GenerateContextType
  /** The operation's summary: `nothing` when there is none. */
  summary: Maybe<string>
  /** The operation's description: `nothing` when there is none. */
  description: Maybe<string>
}

/**
 * An operation's summary as its `#` heading, then its description — the
 * Markdown counterpart of the docs viewer's `Summary`. Each block is written
 * only when the operation has it.
 */
export class Summary extends SnippetBase {
  blocks: List<Heading | Description>

  constructor({ context, blocks }: SummaryArgs) {
    super({ context })

    this.blocks = blocks
  }

  /** `nothing` when the operation has neither a summary nor a description. */
  static from({ context, summary, description }: SummaryFromArgs): Summary | Nothing {
    const blocks = new List<Heading | Description>(
      [
        Nothing.is(summary) ? nothing : new Heading({ context, level: 1, text: summary.trim() }),
        Description.from({ context, description })
      ],
      '\n\n'
    )

    return blocks.isNothing() ? nothing : new Summary({ context, blocks })
  }

  override toString(): string {
    return `${this.blocks}`
  }
}
