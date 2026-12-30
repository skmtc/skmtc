import { ReExportBase } from '@skmtc/core/ReExportBase'
import { basename } from '@std/path/posix/basename'
import { RsUse } from '@/src/RsUse.ts'
import { MODULE_FILE, toModuleName } from '@/src/toModuleName.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/** Constructor arguments for {@link RsModule}. */
export type RsModuleArgs = {
  /** The export path of the file that is the module: `@/types/order.rs`, or `@/types/mod.rs` for a folder. */
  path: string
  /** The names of the module that its parent makes public as its own. */
  names: string[]
}

/**
 * One module of a folder, as the `mod.rs` of the folder declares it.
 *
 * Rust compiles a file only when another file declares it as a module.
 * So each generated file has one line in the `mod.rs` of its folder, and
 * the names that it declares are public from the folder:
 *
 * ```rust
 * pub mod order;
 *
 * pub use order::Order;
 * ```
 *
 * A folder is a module too: its `mod.rs` has one line in the `mod.rs` of
 * the folder above (`pub mod types;`).
 *
 * It is Rust's re-export, and the engine keeps it as one.
 */
export class RsModule extends ReExportBase {
  path: string
  names: string[]
  name: string
  declaration: RsModuleDeclaration
  reExport: RsReExport

  constructor({ path, names }: RsModuleArgs) {
    super()
    this.path = path
    this.names = names
    this.name = toModuleName(path)
    this.declaration = new RsModuleDeclaration({ name: this.name, fileName: basename(path) })
    this.reExport = new RsReExport({ module: this.name, names })
  }

  /** One file is one module. */
  override mergeKey(): string {
    return this.path
  }

  /** The names of both, from the one module. */
  override merge(other: ReExportBase): RsModule {
    return new RsModule({
      path: this.path,
      names: other instanceof RsModule ? [...this.names, ...other.names] : this.names
    })
  }

  override toString(): string {
    return `${this.declaration}`
  }
}

/** Constructor arguments for {@link RsModuleDeclaration}. */
export type RsModuleDeclarationArgs = {
  name: string
  /** The name of the file that is the module. */
  fileName: string
}

/**
 * The declaration of a module: `pub mod order;`.
 *
 * Rust looks for the module `order` in `order.rs` and in `order/mod.rs`.
 * A file with another name says where it is: the engine adds `.generated`
 * to the name of a file by default, and the declaration is then
 *
 * ```rust
 * #[path = "order.generated.rs"]
 * pub mod order;
 * ```
 */
export class RsModuleDeclaration {
  name: string
  fileName: string
  /** Whether Rust finds the file from the name of the module. */
  isFound: boolean

  constructor({ name, fileName }: RsModuleDeclarationArgs) {
    this.name = name
    this.fileName = fileName
    this.isFound = fileName === `${name}.rs` || fileName === MODULE_FILE
  }

  /** The modules of a folder are sorted by name. */
  get sortKey(): string {
    return this.name
  }

  toString(): string {
    return this.isFound
      ? `pub mod ${this.name};`
      : `#[path = ${toStringLiteral(this.fileName)}]
pub mod ${this.name};`
  }
}

/** Constructor arguments for {@link RsReExport}. */
export type RsReExportArgs = {
  /** The name of the module that has the names. */
  module: string
  names: string[]
}

/**
 * The line that makes the names of a module public from its parent:
 * `pub use order::Order;`. A module with no public name has no line.
 */
export class RsReExport {
  module: string
  names: string[]
  use: RsUse

  constructor({ module, names }: RsReExportArgs) {
    this.module = module
    this.names = names
    this.use = new RsUse({ path: module, names, exported: true })
  }

  /** The lines of a folder are sorted by the name of the module. */
  get sortKey(): string {
    return this.module
  }

  /** True when the module has no public name, so the list of the lines leaves it out. */
  isNothing(): boolean {
    return this.names.length === 0
  }

  toString(): string {
    return this.isNothing() ? '' : `${this.use}`
  }
}
