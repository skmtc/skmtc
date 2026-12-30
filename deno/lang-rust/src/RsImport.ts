import { ImportBase } from '@skmtc/core/ImportBase'
import { hasWorkspaceAnchor } from '@skmtc/core/normalizeWorkspacePath'
import { rustStandardCrates } from '@/src/keywords.ts'
import { RsModulePath } from '@/src/RsModulePath.ts'
import { RsUse } from '@/src/RsUse.ts'

/**
 * Where a `use` goes in a file. `rustfmt` and the Rust style guide keep
 * three groups with a blank line between: the standard library, the
 * other crates, and the modules of the project.
 */
export type RsImportGroup = 'standard' | 'external' | 'project'

/** Constructor arguments for {@link RsImport}. */
export type RsImportArgs = {
  /** The module that has the names: a Rust path (`serde`), or an export path (`@/types/order.rs`). */
  module: string
  names: string[]
  /**
   * The export path of the file that has the import. The path of a module
   * of the project starts from it. {@link import('@/src/RsFile.ts').RsFile}
   * sets it when it takes the import.
   */
  from?: string
}

/**
 * Rust's import: the names that a file reads from one module.
 *
 * The module has two forms:
 *
 * - a Rust path (`'serde'`, `'std::collections'`), which a generator
 *   registers for a crate;
 * - an export path (`'@/types/order.rs'`), which is a file of the project.
 *   The engine passes this form for a definition in another file, and the
 *   import is `use super::order::Order;`: see {@link RsModulePath}. The
 *   `mod.rs` of a folder is the folder, so `{ '@/mod.rs': ['client'] }` in
 *   `@/operations.rs` is `use super::client;`.
 */
export class RsImport extends ImportBase {
  module: string
  names: string[]
  from: string
  group: RsImportGroup
  path: RsModulePath | string

  constructor({ module, names, from = module }: RsImportArgs) {
    super()
    this.module = module
    this.names = names
    this.from = from
    this.group = new RsImportOrigin(module).group
    this.path = this.group === 'project' ? new RsModulePath({ from, to: module }) : module
  }

  /** The `use` declarations of a group are sorted by path. */
  get sortKey(): string {
    return `${this.path}`
  }

  /** The names of one module are one `use`. */
  override mergeKey(): string {
    return this.module
  }

  /** The names of both imports, from the one module. */
  override merge(other: ImportBase): RsImport {
    return new RsImport({
      module: this.module,
      names: other instanceof RsImport ? [...this.names, ...other.names] : this.names,
      from: this.from
    })
  }

  /** One `use` declaration: `use serde::{Deserialize, Serialize};`. */
  override toString(): string {
    return `${new RsUse({ path: this.path, names: this.names })}`
  }
}

/** Where a module is from: the project, the standard library or another crate. */
class RsImportOrigin {
  group: RsImportGroup

  constructor(module: string) {
    const crateGroup = rustStandardCrates.has(module.split('::')[0]) ? 'standard' : 'external'

    this.group = hasWorkspaceAnchor(module) ? 'project' : crateGroup
  }
}
