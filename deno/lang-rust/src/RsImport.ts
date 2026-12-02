import { ImportBase } from '@skmtc/core/ImportBase'
import { hasWorkspaceAnchor } from '@skmtc/core/normalizeWorkspacePath'
import { rustStandardCrates } from '@/src/keywords.ts'
import { RsUse } from '@/src/RsUse.ts'
import { toModuleName } from '@/src/toModuleName.ts'

/**
 * Where a `use` goes in a file. `rustfmt` and the Rust style guide keep
 * three groups with a blank line between: the standard library, the
 * other crates, and the modules of the project.
 */
export type RsImportGroup = 'standard' | 'external' | 'project'

/** Constructor arguments for {@link RsImport}. */
export type RsImportArgs = {
  /** The module that has the names: a Rust path (`serde`), or an export path (`@/order.rs`). */
  module: string
  names: string[]
}

/**
 * Rust's import: the names that a file reads from one module.
 *
 * The module has two forms:
 *
 * - a Rust path (`'serde'`, `'std::collections'`), which a generator
 *   registers for a crate;
 * - an export path (`'@/order.rs'`), which is a file of the project. The
 *   engine passes this form for a definition in another file. A file is
 *   a module, and the files of one folder are the modules of one parent,
 *   so the import is `use super::order::Order;`.
 */
export class RsImport extends ImportBase {
  module: string
  names: string[]

  constructor({ module, names }: RsImportArgs) {
    super()
    this.module = module
    this.names = names
  }

  /** The group of the import, from its module. */
  get group(): RsImportGroup {
    if (hasWorkspaceAnchor(this.module)) {
      return 'project'
    }

    return rustStandardCrates.has(this.module.split('::')[0]) ? 'standard' : 'external'
  }

  /** The module as a Rust path: `serde`, or `super::order` for a file of the project. */
  get path(): string {
    return this.group === 'project' ? `super::${toModuleName(this.module)}` : this.module
  }

  /** The names of one module are one `use`. */
  override mergeKey(): string {
    return this.module
  }

  /** The names of both imports, from the one module. */
  override merge(other: ImportBase): RsImport {
    return new RsImport({
      module: this.module,
      names: other instanceof RsImport ? [...this.names, ...other.names] : this.names
    })
  }

  /** One `use` declaration: `use serde::{Deserialize, Serialize};`. */
  override toString(): string {
    return `${new RsUse({ path: this.path, names: this.names })}`
  }
}
