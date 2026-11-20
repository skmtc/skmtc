import type { GroupHelp } from './enrichments.ts'

/** Arguments for {@link GroupAbout}. */
type GroupAboutArgs = {
  /** The group's help from the `GroupCatalog`, or `undefined` when it has none. */
  help: GroupHelp | undefined
}

/**
 * The texts that commander shows for one group. Each text is `''` when the
 * group has none.
 */
export class GroupAbout {
  /** The group's help text, and its line in the parent's help. */
  description: string
  /** The text after the group's generated help. */
  epilogue: string

  constructor({ help }: GroupAboutArgs) {
    this.description = help?.description.trim() ?? ''
    this.epilogue = help?.epilogue?.trim() ?? ''
  }
}
