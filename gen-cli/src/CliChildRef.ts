import type { GenerateContextType } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { match } from 'ts-pattern'
import { CliLazyChild } from './CliLazyChild.ts'
import type { CliSlot } from './CliSlot.ts'

/** Arguments for {@link CliChildRef}. */
type CliChildRefArgs = {
  context: GenerateContextType
  /** The child's claimed name in its parent. */
  slot: CliSlot
  /** The child's identifier in its own file. */
  identifier: string
  /** The child's own file. */
  exportPath: string
  /** Whether the parent's help leaves the child out. It stays callable. */
  hidden: boolean
}

/**
 * A child's `.addCommand(...)` in its parent. The constructor adds the child
 * to the parent and registers the import that the child's name needs.
 */
export class CliChildRef extends TsSnippet {
  cliName: string
  /** The child's identifier in its own file. */
  identifier: string
  /** Whether the parent's help leaves the child out. */
  hidden: boolean

  constructor({ context, slot, identifier, exportPath, hidden }: CliChildRefArgs) {
    super({ context })

    this.cliName = slot.cliName
    this.identifier = identifier
    this.hidden = hidden

    slot.parent.add(this)

    this.register({ imports: { [exportPath]: [identifier] }, destinationPath: slot.parentPath.indexFile })
  }

  override toString(): string {
    return `.addCommand(${this.identifier}${this.hidden ? ', { hidden: true }' : ''})`
  }
}

/** Arguments for {@link addChild}. */
type AddChildArgs = CliChildRefArgs & {
  /** The child's line in its parent's help: what commander lists for it. */
  summary: string
}

/**
 * Add a child to its parent: a top-level child is an `.addLazyChild({...})`
 * that loads on demand (spec R42), any other child an `.addCommand(...)`
 * with a header import.
 */
export const addChild = ({ summary, ...args }: AddChildArgs): CliChildRef | CliLazyChild =>
  match(args.slot.parentPath)
    .with({ kind: 'program' }, () => new CliLazyChild({ ...args, summary }))
    .with({ kind: 'group' }, () => new CliChildRef(args))
    .exhaustive()
