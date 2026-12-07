import type { Maybe } from '@skmtc/core'
import { CliProse } from './CliProse.ts'
import type { GroupHelp } from './enrichments.ts'

/** Arguments for {@link GroupAbout}. */
type GroupAboutArgs = {
  /** The group's help from the `GroupCatalog`. `{}` when it has none. */
  help: Partial<GroupHelp>
}

/**
 * The texts that commander shows for one group. A text is `nothing` when the
 * group has none.
 */
export class GroupAbout {
  /** The group's help text, and its line in the parent's help. */
  description: Maybe<string>
  /** The text after the group's generated help. */
  epilogue: Maybe<string>

  constructor({ help }: GroupAboutArgs) {
    this.description = new CliProse({ text: help.description }).text
    this.epilogue = new CliProse({ text: help.epilogue }).text
  }
}
