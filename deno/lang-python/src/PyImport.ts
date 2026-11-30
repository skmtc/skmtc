import { ImportBase, hasWorkspaceAnchor } from '@skmtc/core'
import type { IdentifierBase } from '@skmtc/core'
import { toModuleName } from '@/src/toModuleName.ts'

/**
 * The concise import form a Python generator passes to `register`:
 * `'BaseModel'`, or `{ name: 'Field', alias: 'PydanticField' }` for
 * `from pydantic import Field as PydanticField`.
 */
export type PyImportNameArg = string | { name: string; alias?: string }

/** One imported name of a {@link PyImport}. */
export type PyImportSpecifier = {
  name: string
  alias?: string
}

/**
 * Where an import goes in the file's header. PEP 8 puts imports in groups
 * with a blank line between: `__future__` first, then modules from outside
 * the project, then the project's own modules.
 */
export type PyImportGroup = 'future' | 'absolute' | 'relative'

const toSpecifier = (argument: PyImportNameArg): PyImportSpecifier =>
  typeof argument === 'string' ? { name: argument } : argument

const toSpecifierText = ({ name, alias }: PyImportSpecifier): string =>
  alias === undefined ? name : `${name} as ${alias}`

/**
 * Python's import: the names taken from one module.
 *
 * The module has two forms:
 *
 * - a dotted module (`'pydantic'`, `'typing'`), which a generator
 *   registers for a library;
 * - an export path (`'@/petstore/types/pet.py'`), which is a file of the
 *   project. The engine passes this form for a definition in another
 *   file. {@link toStatement} writes it as a relative import.
 *
 * With names, it renders `from module import a, b`. With no names, it
 * renders `import module`. The two forms of one module are separate
 * statements, so each has its own {@link mergeKey}.
 */
export class PyImport extends ImportBase {
  module: string
  specifiers: PyImportSpecifier[]

  constructor(module: string, specifiers: PyImportSpecifier[]) {
    super()
    this.module = module
    this.specifiers = specifiers
  }

  /** Build from the concise `{ module: PyImportNameArg[] }` form a generator passes. */
  static fromConcise(module: string, names: PyImportNameArg[]): PyImport {
    return new PyImport(module, names.map(toSpecifier))
  }

  /**
   * The import of one definition from the file at `module`: what the engine
   * registers when a generator refers to a definition in another file.
   * Every Python import has one form, so the identifier's `type` is not
   * read.
   */
  static fromIdentifier(module: string, identifier: IdentifierBase): PyImport {
    return new PyImport(module, [{ name: identifier.name }])
  }

  get group(): PyImportGroup {
    if (this.module === '__future__') {
      return 'future'
    }

    return hasWorkspaceAnchor(this.module) ? 'relative' : 'absolute'
  }

  override mergeKey(): string {
    return this.specifiers.length === 0 ? `import ${this.module}` : `from ${this.module}`
  }

  override merge(other: ImportBase): ImportBase {
    if (!(other instanceof PyImport)) {
      throw new Error(`Cannot merge a PyImport with a ${other.constructor.name}`)
    }

    const byText = new Map(
      [...this.specifiers, ...other.specifiers].map(specifier => [
        toSpecifierText(specifier),
        specifier
      ])
    )

    return new PyImport(this.module, [...byText.values()])
  }

  /**
   * The statement as the file at `destinationPath` writes it. Names are
   * sorted, so the bytes do not depend on the order of registration.
   */
  toStatement(destinationPath: string): string {
    const module = toModuleName({ destinationPath, module: this.module })

    if (this.specifiers.length === 0) {
      return `import ${module}`
    }

    return `from ${module} import ${this.specifiers.map(toSpecifierText).sort().join(', ')}`
  }

  /**
   * The statement for a dotted module. An export path needs the path of the
   * importing file, which this signature cannot take: {@link PyFile} renders
   * through {@link toStatement}.
   */
  override toString(): string {
    return this.toStatement(this.module)
  }
}
