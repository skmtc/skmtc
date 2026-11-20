import type { GenerateContextType } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import type { List } from '@skmtc/lang-typescript'
import invariant from 'tiny-invariant'
import type { GroupCatalog } from './GroupCatalog.ts'

/** One child's `.addCommand(...)` or lazy entry: what `add` needs from a child. */
export type CliChild = {
  /** The child's name on the command line. */
  cliName: string
  toString(): string
}

/** Arguments for {@link CliParent}. */
type CliParentArgs = {
  context: GenerateContextType
  /** Every group's help text, built once by the program and handed down. */
  catalog: GroupCatalog
  /** An empty list, in the parent's form, that the children add themselves to. */
  children: List<CliChild[]>
}

/**
 * A command that holds other commands: the program, or a group. Each child
 * adds itself, as a gen-msw route adds itself to its list. The subclass
 * renders its own calls, then its children.
 *
 * `claim` and `add` are the accumulator methods: the one exception to
 * "constructor and `toString` only".
 */
export abstract class CliParent extends TsSnippet {
  catalog: GroupCatalog
  claimedNames: Set<string>
  /** The children, in the order they were added. */
  children: List<CliChild[]>

  constructor({ context, catalog, children }: CliParentArgs) {
    super({ context })

    this.catalog = catalog
    this.claimedNames = new Set()
    this.children = children
  }

  /**
   * Reserve a child's name. A name the parent already has is an error (spec
   * R5, R6), which fails the run: the consumer renames one of the two. A
   * child claims before it registers anything.
   */
  claim(cliName: string): void {
    if (this.claimedNames.has(cliName)) {
      throw new Error(
        `'${cliName}' is already a command or group here. Rename one of the two with a 'name' or 'group' enrichment, or an x-forge-method-name or x-forge-group-name extension.`,
      )
    }

    this.claimedNames.add(cliName)
  }

  /** Add a child whose name was claimed. */
  add(child: CliChild): void {
    invariant(this.claimedNames.has(child.cliName), `'${child.cliName}' was not claimed before it was added`)

    this.children.values.push(child)
  }
}
