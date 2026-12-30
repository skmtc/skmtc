import { CodeFileBase } from '@skmtc/core/CodeFileBase'
import type { ImportBase } from '@skmtc/core/ImportBase'
import { Maybe } from '@skmtc/core/Nothing'
import type { ReExportBase } from '@skmtc/core/ReExportBase'
import { RsFileDefinitions, RsGeneratedNotice, RsSortedSection } from '@/src/RsFileSections.ts'
import { RsImport, type RsImportGroup } from '@/src/RsImport.ts'
import { RsModule, type RsModuleDeclaration, type RsReExport } from '@/src/RsModule.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** Constructor arguments for {@link RsFile}: the `Lang.createFile` shape. */
export type RsFileArgs = {
  path: WorkspacePath
}

/**
 * The fields of a {@link RsImport}, as an import from another copy of this
 * package has them. A bundle can hold two versions of the package, and an
 * `instanceof` test is then false for an import that is a Rust import.
 */
type RsImportFields = {
  module: string
  names: string[]
}

const hasRsImportFields = (entry: object): entry is RsImportFields =>
  'module' in entry && typeof entry.module === 'string' && 'names' in entry &&
  Array.isArray(entry.names)

/** The fields of a {@link RsModule}, for the same reason. */
type RsModuleFields = {
  path: string
  names: string[]
}

const hasRsModuleFields = (entry: object): entry is RsModuleFields =>
  'path' in entry && typeof entry.path === 'string' && 'names' in entry &&
  Array.isArray(entry.names)

/**
 * Rust's code file: one module.
 *
 * It renders, in this order, with a blank line between the parts:
 *
 * 1. `custom`, the leading content of the file. With none, it is the line
 *    that says the file is generated ({@link RsGeneratedNotice}).
 * 2. The `use` declarations in three groups: the standard library, the
 *    other crates, and the modules of the project. Each group is sorted,
 *    so the bytes do not depend on the order of registration.
 * 3. The modules that the file declares, and then the names that it makes
 *    public from them. Only the `mod.rs` of a folder has these.
 * 4. The definitions, in the order they were added.
 *
 * A file is a module, and the `mod.rs` of a folder is the module of the
 * folder. So a definition in another file is
 * `use super::order::Order;` in the same folder, and
 * `use super::types::order::Order;` from the folder above: see
 * {@link import('@/src/RsModulePath.ts').RsModulePath}.
 */
export class RsFile extends CodeFileBase {
  /** The definitions of the file, by name. The first one of a name stays. */
  index: RsFileDefinitions = new RsFileDefinitions()

  /** Imports by {@link RsImport.mergeKey}. */
  imports: Map<string, RsImport> = new Map()

  /** The modules that the file declares, by {@link RsModule.mergeKey}. */
  modules: Map<string, RsModule> = new Map()

  notice: RsGeneratedNotice = new RsGeneratedNotice()
  /** The `use` declarations of each group. */
  uses: Record<RsImportGroup, RsSortedSection<RsImport>> = {
    standard: new RsSortedSection(),
    external: new RsSortedSection(),
    project: new RsSortedSection()
  }
  /** The lines that declare the modules: `pub mod order;`. */
  moduleDeclarations: RsSortedSection<RsModuleDeclaration> = new RsSortedSection()
  /** The lines that make the names of the modules public: `pub use order::Order;`. */
  reExports: RsSortedSection<RsReExport> = new RsSortedSection()

  constructor({ path }: RsFileArgs) {
    super({ path })
  }

  override addImports(incoming: ImportBase[]): void {
    for (const entry of incoming) {
      if (!hasRsImportFields(entry)) {
        throw new Error(
          `Cannot add a ${entry.constructor.name} to '${this.path}': it is not a Rust import`
        )
      }

      const importEntry = new RsImport({ module: entry.module, names: entry.names, from: this.path })

      const key = importEntry.mergeKey()

      const existing = Maybe.fromUndefined(this.imports.get(key))
      const line = existing.map(present => present.merge(importEntry)).valueOr(importEntry)

      this.imports.set(key, line)
      this.uses[line.group].put({ line, existing })
    }
  }

  /** Rust's re-export is a module that the file declares, with the names it makes public. */
  override addReExports(incoming: ReExportBase[]): void {
    for (const entry of incoming) {
      if (!hasRsModuleFields(entry)) {
        throw new Error(
          `Cannot add a ${entry.constructor.name} to '${this.path}': it is not a Rust module`
        )
      }

      const module = new RsModule({ path: entry.path, names: entry.names })

      const key = module.mergeKey()

      const existing = Maybe.fromUndefined(this.modules.get(key))
      const merged = existing.map(present => present.merge(module)).valueOr(module)

      this.modules.set(key, merged)

      this.moduleDeclarations.put({
        line: merged.declaration,
        existing: existing.map(({ declaration }) => declaration)
      })

      this.reExports.put({
        line: merged.reExport,
        existing: existing.map(({ reExport }) => reExport)
      })
    }
  }

  override toString(): string {
    return `${this.custom.valueOr(this.notice)}${this.uses.standard}${this.uses.external}${this.uses.project}${this.moduleDeclarations}${this.reExports}${this.index}
`
  }
}
