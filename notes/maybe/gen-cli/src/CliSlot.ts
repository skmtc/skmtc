import type { GenerateContextType } from '@skmtc/core'
import { createVariable, defineAndRegister } from '@skmtc/lang-typescript'
import { CliParent } from './CliParent.ts'
import type { ParentPath } from './CommandPath.ts'

/** Arguments for {@link CliSlot}. */
type CliSlotArgs = {
  context: GenerateContextType
  /** The group or program the child goes into. */
  parentPath: ParentPath
  /** The child's name on the command line. */
  cliName: string
}

/**
 * A child's reserved name in its parent. The constructor finds the parent, or
 * creates it when this is its first child, and claims the name.
 *
 * A command or group builds its slot first and its `CliChildRef` last: a
 * clash fails before anything is registered, and a child that fails after
 * the claim is never added.
 */
export class CliSlot {
  parentPath: ParentPath
  parent: CliParent
  cliName: string

  constructor({ context, parentPath, cliName }: CliSlotArgs) {
    const found = context.findDefinition({ name: parentPath.identifier, exportPath: parentPath.indexFile })
    // Only a model is ever pending; a group's index never is.
    const existing = found === undefined || found.isPending() ? undefined : found.value

    this.parentPath = parentPath
    this.cliName = cliName
    this.parent = existing instanceof CliParent ? existing : defineAndRegister(context, {
      identifier: createVariable(parentPath.identifier),
      value: parentPath.toProducer(context),
      destinationPath: parentPath.indexFile,
    }).value

    this.parent.claim(cliName)
  }
}
