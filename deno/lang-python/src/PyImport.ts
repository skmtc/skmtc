import { ImportBase, hasWorkspaceAnchor } from '@skmtc/core'
import type { IdentifierBase } from '@skmtc/core'
import { Maybe, nothing } from '@skmtc/core/Nothing'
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
  /** The name that the file reads it by, or `nothing` for its own name. */
  alias: Maybe<string>
}

/** The name that a file gives to an import: the ` as PydanticField` of a statement. */
export class PyAlias {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return ` as ${this.name}`
  }
}

/**
 * Where an import goes in the file. PEP 8 puts the imports of the header in
 * groups with a blank line between: `__future__` first, then modules from
 * outside the project, then the project's own modules. A `deferred` import
 * goes below the definitions.
 */
export type PyImportGroup = 'future' | 'absolute' | 'relative' | 'deferred'

/** Constructor options for {@link PyImport}. */
export type PyImportOptions = {
  /**
   * Whether the statement goes below the definitions of the file.
   *
   * Two modules that import each other in their headers cannot both load:
   * the second one asks the first for a name that the first has not defined
   * yet. With the import below its definitions, each module defines its
   * names before it loads the other. The names are for annotations only,
   * which `from __future__ import annotations` keeps as text until they are
   * read.
   */
  deferred?: boolean
}

const toSpecifier = (argument: PyImportNameArg): PyImportSpecifier =>
  typeof argument === 'string'
    ? { name: argument, alias: nothing }
    : { name: argument.name, alias: Maybe.fromUndefined(argument.alias) }

const toSpecifierText = ({ name, alias }: PyImportSpecifier): string =>
  `${name}${alias.map(text => new PyAlias(text))}`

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
  deferred: boolean

  constructor(
    module: string,
    specifiers: PyImportSpecifier[],
    { deferred = false }: PyImportOptions = {}
  ) {
    super()
    this.module = module
    this.specifiers = specifiers
    this.deferred = deferred
  }

  /** Build from the concise `{ module: PyImportNameArg[] }` form a generator passes. */
  static fromConcise(
    module: string,
    names: PyImportNameArg[],
    options: PyImportOptions = {}
  ): PyImport {
    return new PyImport(module, names.map(toSpecifier), options)
  }

  /**
   * The import of one definition from the file at `module`: what the engine
   * registers when a generator refers to a definition in another file.
   * Every Python import has one form, so the identifier's `type` is not
   * read.
   */
  static fromIdentifier(module: string, identifier: IdentifierBase): PyImport {
    return new PyImport(module, [{ name: identifier.name, alias: nothing }])
  }

  get group(): PyImportGroup {
    if (this.deferred) {
      return 'deferred'
    }

    if (this.module === '__future__') {
      return 'future'
    }

    return hasWorkspaceAnchor(this.module) ? 'relative' : 'absolute'
  }

  override mergeKey(): string {
    return this.specifiers.length === 0 ? `import ${this.module}` : `from ${this.module}`
  }

  override merge(other: ImportBase): PyImport {
    if (!(other instanceof PyImport)) {
      throw new Error(`Cannot merge a PyImport with a ${other.constructor.name}`)
    }

    const byText = new Map(
      [...this.specifiers, ...other.specifiers].map(specifier => [
        toSpecifierText(specifier),
        specifier
      ])
    )

    // One reference that must wait makes the statement wait for all.
    return new PyImport(this.module, [...byText.values()], {
      deferred: this.deferred || other.deferred
    })
  }

  /**
   * The statement as the file at `destinationPath` writes it. Names are
   * sorted, so the bytes do not depend on the order of registration.
   */
  toStatement(destinationPath: string): string {
    const module = toModuleName({ destinationPath, module: this.module })

    // Linters report an import below other code (E402). This one is there on purpose.
    const marker = this.deferred ? '  # noqa: E402' : ''

    if (this.specifiers.length === 0) {
      // Python has no `import .module`: a relative import names what it takes.
      if (hasWorkspaceAnchor(this.module)) {
        throw new Error(
          `The import of '${this.module}' into '${destinationPath}' has no names. ` +
            `An import of a project file is relative, and Python writes it as 'from … import name'.`
        )
      }

      return `import ${module}${marker}`
    }

    const names = this.specifiers.map(toSpecifierText).sort().join(', ')

    return `from ${module} import ${names}${marker}`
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
