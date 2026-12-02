// No own-path export in core for ImportBase.
import { ImportBase } from '@skmtc/core'
import { hasWorkspaceAnchor } from '@skmtc/core/normalizeWorkspacePath'

/**
 * The concise import form a Swift generator passes to `register`: the
 * name of a module (`'Foundation'`).
 */
export type SwiftImportArg = string

/** Constructor arguments for {@link SwiftImport}. */
export type SwiftImportArgs = {
  module: string
}

/**
 * Swift's import: one module.
 *
 * Swift imports a module, never a name, and reads each public name of the
 * module with no prefix (`Date`). The `module` has two forms:
 *
 * - the name of a module (`'Foundation'`), which a generator registers
 *   for a library;
 * - an export path (`'@/Pet.swift'`), which is a file of the project. The
 *   engine passes this form for a definition in another file. Every file
 *   of a project is in one module, and a file reads a name of its own
 *   module with no import, so it renders nothing.
 */
export class SwiftImport extends ImportBase {
  module: string

  constructor({ module }: SwiftImportArgs) {
    super()
    this.module = module
  }

  /** Whether the import names a file of the project, which is in the module of the file that reads it. */
  get isProjectFile(): boolean {
    return hasWorkspaceAnchor(this.module)
  }

  override mergeKey(): string {
    return this.module
  }

  /** Two imports of one module are the same import. */
  override merge(_other: ImportBase): SwiftImport {
    return this
  }

  /** One import line: `import Foundation`. */
  override toString(): string {
    return `import ${this.module}`
  }
}
