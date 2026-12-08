import type { GenerateContextType } from '@skmtc/core'
import { TsDynamicImport, TsSnippet } from '@skmtc/lang-typescript'
import type { CliSlot } from './CliSlot.ts'

/** Arguments for {@link CliLazyChild}. */
type CliLazyChildArgs = {
  context: GenerateContextType
  /** The child's claimed name in the program. */
  slot: CliSlot
  /** The child's identifier in its own file. */
  identifier: string
  /** The child's own file. */
  exportPath: string
  /** Whether the root's help leaves the child out. It stays callable. */
  hidden: boolean
  /** The child's line in the root's help: what commander lists for it once loaded. */
  summary: string
}

/**
 * A top-level child's `.addLazyChild({...})` in the program (spec R42): its
 * name, its help line, and a loader that imports its file on demand. The
 * program's file gets no header import of the child, so the child's module,
 * and everything under it, loads only when the child is called.
 */
export class CliLazyChild extends TsSnippet {
  cliName: string
  /** The child's line in the root's help. */
  summary: string
  /** Whether the root's help leaves the child out. */
  hidden: boolean
  /** `import('@/cli/d1/index.generated.ts')`. */
  module: TsDynamicImport
  /** The child's identifier in its own file. */
  identifier: string

  constructor({ context, slot, identifier, exportPath, hidden, summary }: CliLazyChildArgs) {
    super({ context })

    this.cliName = slot.cliName
    this.summary = summary
    this.hidden = hidden
    this.module = new TsDynamicImport({ context, module: exportPath, destinationPath: slot.parentPath.indexFile })
    this.identifier = identifier

    slot.parent.add(this)
  }

  override toString(): string {
    const name = JSON.stringify(this.cliName)
    const summary = JSON.stringify(this.summary)
    const load = `async () => (await ${this.module}).${this.identifier}`

    return `.addLazyChild({ name: ${name}, summary: ${summary}, hidden: ${this.hidden}, load: ${load} })`
  }
}
