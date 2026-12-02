// No own-path export in core: ImportBase.
import { ImportBase } from '@skmtc/core'
import { hasWorkspaceAnchor } from '@skmtc/core/normalizeWorkspacePath'
import type { ClientSettings } from '@skmtc/core/Settings'
import { toNamespaceName } from '@/src/toNamespaceName.ts'

/** Constructor arguments for {@link CsImport}. */
export type CsImportArgs = {
  path: string
}

/**
 * C#'s import: one namespace.
 *
 * C# imports a namespace, never a name, and then reads each name of the
 * namespace as it is (`JsonElement`). The path has two forms:
 *
 * - a namespace (`'System.Text.Json'`), which a generator registers for a
 *   library;
 * - an export path (`'@/Pet.cs'`), which is a file of the project. The
 *   engine passes this form for a definition in another file. Its
 *   namespace comes from its folder ({@link toNamespaceName}).
 *   {@link import('@/src/CsFile.ts').CsFile} renders nothing for a file
 *   of its own namespace.
 */
export class CsImport extends ImportBase {
  path: string

  constructor({ path }: CsImportArgs) {
    super()
    this.path = path
  }

  /** The namespace that the import names, for a project with these settings. */
  toNamespace(settings: ClientSettings | undefined): string {
    return hasWorkspaceAnchor(this.path) ? toNamespaceName(this.path, settings) : this.path
  }

  override mergeKey(): string {
    return this.path
  }

  /** Two imports of one key are the same import. */
  override merge(_other: ImportBase): CsImport {
    return this
  }

  /** The `using` line of a library namespace: `using System.Text.Json;`. */
  override toString(): string {
    return `using ${this.path};`
  }
}
