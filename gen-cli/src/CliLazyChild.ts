import type { GenerateContextType } from '@skmtc/core'
import { List, TsDynamicImport, TsSnippet } from '@skmtc/lang-typescript'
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

/** Arguments for {@link CliLazyLoader}. */
type CliLazyLoaderArgs = {
  context: GenerateContextType
  /** `import('@/cli/d1/index.generated.ts')`. */
  load: TsDynamicImport
  /** The child's identifier in its own file. */
  identifier: string
}

/** `() => import('...').then(({ d1Group }) => d1Group)`: the child's loader. */
class CliLazyLoader extends TsSnippet {
  load: TsDynamicImport
  identifier: string

  constructor({ context, load, identifier }: CliLazyLoaderArgs) {
    super({ context })

    this.load = load
    this.identifier = identifier
  }

  override toString(): string {
    return `() => ${this.load}.then(({ ${this.identifier} }) => ${this.identifier})`
  }
}

/**
 * A top-level child's entry in `lazyChildren` (spec R42): its name, its help
 * line, and a loader that imports its file on demand. The program's file
 * gets no header import of the child, so the child's module, and everything
 * under it, loads only when the child is called.
 */
export class CliLazyChild extends TsSnippet {
  cliName: string
  /** `{name: "d1", summary: "...", hidden: false, load: () => ...}`. */
  entry: List

  constructor({ context, slot, identifier, exportPath, hidden, summary }: CliLazyChildArgs) {
    super({ context })

    this.cliName = slot.cliName

    const load = new TsDynamicImport({ context, module: exportPath, destinationPath: slot.parentPath.indexFile })

    this.entry = List.toObject([
      List.toKeyValue('name', JSON.stringify(slot.cliName)),
      List.toKeyValue('summary', JSON.stringify(summary)),
      List.toKeyValue('hidden', `${hidden}`),
      List.toKeyValue('load', new CliLazyLoader({ context, load, identifier })),
    ])

    slot.parent.add(this)
  }

  override toString(): string {
    return `${this.entry}`
  }
}
