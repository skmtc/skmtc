import { fromUndefined, type GenerateContextType, type Maybe } from '@skmtc/core'
import { List } from '@skmtc/lang-typescript'
import { CliDescription, CliExitOverride, CliHelpAfter, CliNewCommand, CliSortHelp } from './CliCalls.ts'
import { addChild } from './CliChildRef.ts'
import { CliParent } from './CliParent.ts'
import { CliSlot } from './CliSlot.ts'
import type { GroupPath } from './CommandPath.ts'
import type { GroupHelp } from './enrichments.ts'

/** Arguments for {@link CliGroup}. */
type CliGroupArgs = {
  context: GenerateContextType
  /** The group's place in the command tree. */
  path: GroupPath
}

/**
 * One group: a commander `Command` that holds its own commands and its
 * subgroups, one `.addCommand(...)` each. The first child to arrive creates
 * it. It then adds itself to its parent the same way, so every level up to
 * the program exists.
 */
export class CliGroup extends CliParent {
  newCommand: CliNewCommand
  /** The group's help, from the `GroupCatalog`. `nothing` when it has none. */
  description: Maybe<CliDescription>
  epilogue: Maybe<CliHelpAfter>
  sortHelp: CliSortHelp
  exitOverride: CliExitOverride

  constructor({ context, path }: CliGroupArgs) {
    // First: a name clash fails before this group registers anything. The
    // slot also finds or creates the parent, whose catalog this group shares.
    const slot = new CliSlot({ context, parentPath: path.toParent(), cliName: path.name.kebab })
    // The group's help from the catalog. A group with none has no texts.
    const help: Partial<GroupHelp> = slot.parent.catalog.byKey.get(path.key) ?? {}
    const description = fromUndefined(help.description)

    super({ context, catalog: slot.parent.catalog, children: new List([], { separator: '\n  ' }) })

    this.newCommand = new CliNewCommand({ context, cliName: path.name.kebab })
    this.description = description.map((text) => new CliDescription({ context, text }))
    this.epilogue = fromUndefined(help.epilogue).map((text) => new CliHelpAfter({ context, text }))
    this.sortHelp = new CliSortHelp({ context })
    this.exitOverride = new CliExitOverride({ context, destinationPath: path.indexFile })

    this.register({ imports: { commander: ['Command'] }, destinationPath: path.indexFile })

    addChild({
      context,
      slot,
      identifier: path.identifier,
      exportPath: path.indexFile,
      hidden: false,
      summary: `${description}`,
    })
  }

  override toString(): string {
    return `${this.newCommand}
  ${this.description}
  ${this.epilogue}
  ${this.sortHelp}
  ${this.exitOverride}
  ${this.children}`
  }
}
