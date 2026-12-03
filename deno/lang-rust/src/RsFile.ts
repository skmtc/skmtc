import { CodeFileBase } from '@skmtc/core/CodeFileBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import { FileIndex } from '@skmtc/core/FileIndex'
import type { ImportBase } from '@skmtc/core/ImportBase'
import type { ReExportBase } from '@skmtc/core/ReExportBase'
import {
  RsFileDefinitions,
  RsGeneratedNotice,
  RsModuleDeclarations,
  RsReExports,
  RsUseGroup
} from '@/src/RsFileSections.ts'
import { RsImport } from '@/src/RsImport.ts'
import { RsIdentifier } from '@/src/RsIdentifier.ts'
import { RsModule } from '@/src/RsModule.ts'
import { RsNameScope } from '@/src/RsNameScope.ts'

/** Constructor arguments for {@link RsFile}: the `Lang.createFile` shape. */
export type RsFileArgs = {
  path: string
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
  index: FileIndex<DefinitionBase> = new FileIndex<DefinitionBase>({
    typeOf: identifier => (identifier instanceof RsIdentifier ? identifier.type : undefined)
  })

  /** Imports by {@link RsImport.mergeKey}. */
  imports: Map<string, RsImport> = new Map()

  /** The modules that the file declares, by {@link RsModule.mergeKey}. */
  modules: Map<string, RsModule> = new Map()

  /**
   * The names of the types that the file declares for inline schemas, by
   * the place of each schema: see
   * {@link import('@/src/defineInlineType.ts').defineInlineType}.
   */
  inlineNames: RsNameScope = new RsNameScope()

  notice: RsGeneratedNotice = new RsGeneratedNotice()
  standardUses: RsUseGroup = new RsUseGroup({ imports: this.imports, group: 'standard' })
  externalUses: RsUseGroup = new RsUseGroup({ imports: this.imports, group: 'external' })
  projectUses: RsUseGroup = new RsUseGroup({ imports: this.imports, group: 'project' })
  moduleDeclarations: RsModuleDeclarations = new RsModuleDeclarations(this.modules)
  reExports: RsReExports = new RsReExports(this.modules)
  definitions: RsFileDefinitions = new RsFileDefinitions(this.index)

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

      this.imports.set(key, this.imports.get(key)?.merge(importEntry) ?? importEntry)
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

      this.modules.set(key, this.modules.get(key)?.merge(module) ?? module)
    }
  }

  override toString(): string {
    return `${this.custom ?? this.notice}${this.standardUses}${this.externalUses}${this.projectUses}${this.moduleDeclarations}${this.reExports}${this.definitions}
`
  }
}
