import type { OasOperation } from '@skmtc/core'
import { omitNothing } from './omitNothing.ts'
import { match } from 'ts-pattern'
import type { Availability } from './enrichments.ts'

/** Arguments for {@link CommandAbout}. */
type CommandAboutArgs = {
  operation: OasOperation
  /** The `availability` setting, or `undefined` when there is none. */
  availability: Availability | undefined
}

/**
 * The texts that commander shows for one command. Each text is `''` when the
 * command has none.
 */
export class CommandAbout {
  /**
   * The availability label, then the operation's summary, else the first
   * line of its description. `''` when it is equal to the description:
   * commander then lists the description.
   */
  summary: string
  description: string
  /** What the parent's help lists for the command: the summary, else the description. */
  listed: string

  constructor({ operation, availability }: CommandAboutArgs) {
    const label = match(availability)
      .with('alpha', 'beta', 'preview', 'deprecated', 'legacy', (value) => `[${value}]`)
      .otherwise(() => operation.deprecated ? '[deprecated]' : undefined)

    this.description = (omitNothing(operation.description) ?? omitNothing(operation.summary) ?? '').trim()

    const summary = [label, (omitNothing(operation.summary) ?? this.description.split('\n')[0]).trim()]
      .filter((part) => part !== undefined && part !== '')
      .join(' ')

    this.listed = summary !== '' ? summary : this.description
    this.summary = summary === this.description ? '' : summary
  }
}
