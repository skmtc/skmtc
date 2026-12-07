import { List, type Maybe, Nothing, nothing, type OasOperation } from '@skmtc/core'
import { match } from 'ts-pattern'
import type { Availability } from './enrichments.ts'

/** Arguments for {@link CommandAbout}. */
type CommandAboutArgs = {
  operation: OasOperation
  /** The `availability` setting, or `undefined` when there is none. */
  availability: Availability | undefined
}

/**
 * The texts that commander shows for one command. A text is `nothing` when
 * the command has none.
 */
export class CommandAbout {
  /**
   * The availability label, then the operation's summary, else the first
   * line of its description. `nothing` when it is equal to the description:
   * commander then lists the description.
   */
  summary: Maybe<string>
  /** The operation's description, else its summary, as written. */
  description: Maybe<string>
  /** What the parent's help lists for the command. `''` when the command has no text. */
  listed: string

  constructor({ operation, availability }: CommandAboutArgs) {
    const { summary, description } = operation
    const label = match(availability)
      .returnType<Maybe<string>>()
      .with('alpha', 'beta', 'preview', 'deprecated', 'legacy', (value) => `[${value}]`)
      .otherwise(() => operation.deprecated ? '[deprecated]' : nothing)
    const firstLine = Nothing.is(description) ? nothing : description.trim().split('\n')[0]
    const line = Nothing.is(summary) ? firstLine : summary.trim()

    this.description = Nothing.is(description) ? summary : description
    // The label and the line, with a space between the two that are present.
    this.listed = `${new List([label, line], ' ')}`
    this.summary = this.listed === `${this.description}`.trim() ? nothing : this.listed
  }
}
