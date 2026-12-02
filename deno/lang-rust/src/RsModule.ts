import { ReExportBase } from '@skmtc/core/ReExportBase'
import { basename } from '@std/path/posix/basename'
import { RsUse } from '@/src/RsUse.ts'
import { toModuleName } from '@/src/toModuleName.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/** Constructor arguments for {@link RsModule}. */
export type RsModuleArgs = {
  /** The export path of the file that is the module: `@/models/order.rs`. */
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
 * It is Rust's re-export, and the engine keeps it as one.
 */
export class RsModule extends ReExportBase {
  path: string
  names: string[]

  constructor({ path, names }: RsModuleArgs) {
    super()
    this.path = path
    this.names = names
  }

  /** The name of the module: `order`. */
  get name(): string {
    return toModuleName(this.path)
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

  /** The line that declares the module. */
  toDeclaration(): RsModuleDeclaration {
    return new RsModuleDeclaration({ name: this.name, fileName: basename(this.path) })
  }

  /** The line that makes the names public from the parent, or `undefined` with no name. */
  toReExport(): RsUse | undefined {
    return this.names.length === 0
      ? undefined
      : new RsUse({ path: this.name, names: this.names, exported: true })
  }

  override toString(): string {
    return `${this.toDeclaration()}`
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
 * Rust looks for the module `order` in `order.rs`. A file with another
 * name says where it is: the engine adds `.generated` to the name of a
 * file by default, and the declaration is then
 *
 * ```rust
 * #[path = "order.generated.rs"]
 * pub mod order;
 * ```
 */
export class RsModuleDeclaration {
  name: string
  fileName: string

  constructor({ name, fileName }: RsModuleDeclarationArgs) {
    this.name = name
    this.fileName = fileName
  }

  toString(): string {
    return this.fileName === `${this.name}.rs`
      ? `pub mod ${this.name};`
      : `#[path = ${toStringLiteral(this.fileName)}]
pub mod ${this.name};`
  }
}
