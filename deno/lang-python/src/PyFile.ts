import { CodeFileBase, FileIndex } from '@skmtc/core'
import type { DefinitionBase, ImportBase, ReExportBase } from '@skmtc/core'
import { type Maybe, nothing, Present } from '@skmtc/core/Nothing'
import type { RunSettings } from '@skmtc/core/Settings'
import { PyImport, type PyImportGroup } from '@/src/PyImport.ts'
import { PyIdentifier } from '@/src/PyIdentifier.ts'
import { toModuleParts } from '@/src/toModuleName.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** Constructor arguments for {@link PyFile}: the `Lang.createFile` shape. */
export type PyFileArgs = {
  path: WorkspacePath
  settings: RunSettings
}

/** One name of an import from another copy of this package: a version of it can hold the alias as a string. */
type PyImportSpecifierFields = {
  name: string
  alias?: string | Maybe<string>
}

/**
 * The fields of a {@link PyImport}, as an import from another copy of this
 * package has them. A bundle can hold two versions of the package, and an
 * `instanceof` test is then false for an import that is a Python import.
 */
type PyImportFields = {
  module: string
  specifiers: PyImportSpecifierFields[]
  deferred: boolean
}

const hasPyImportFields = (entry: object): entry is PyImportFields =>
  'module' in entry && typeof entry.module === 'string' &&
  'specifiers' in entry && Array.isArray(entry.specifiers) &&
  'deferred' in entry && typeof entry.deferred === 'boolean'

/**
 * Python's code file: one module.
 *
 * It renders, in this order, with a blank line between the groups:
 *
 * 1. `custom`, the leading content of the file (a comment that says the
 *    file is generated).
 * 2. The `__future__` imports, which Python requires before any other
 *    statement.
 * 3. The imports of modules from outside the project.
 * 4. The imports of the project's own modules, written as relative
 *    imports from this file's package.
 * 5. The definitions, with two blank lines between them (PEP 8).
 * 6. The deferred imports: the ones that close a cycle between two modules
 *    (see {@link import('@/src/PyImport.ts').PyImportOptions}).
 *
 * Imports are sorted in each group, so the bytes do not depend on the
 * order of registration. The standard library and third-party modules are
 * in one group: the consumer's formatter can part them.
 *
 * A definition renders in the order it was added. The engine adds a model
 * when its constructor returns, after the definitions its constructor
 * added, so a class is defined before the class that uses it.
 *
 * Two faults stop the run, because Python would accept the file and do
 * the wrong thing:
 *
 * - a path that Python cannot import, such as `pet.generated.py`;
 * - one name that the file binds twice, from two imports or from an import
 *   and a definition. Python keeps the last one, and the other is lost.
 */
export class PyFile extends CodeFileBase {
  settings: RunSettings

  /** The definitions of the module, by name. The first one of a name stays. */
  index = new FileIndex<DefinitionBase>({
    typeOf: identifier => (identifier instanceof PyIdentifier ? identifier.type : undefined)
  })

  /** Imports by {@link PyImport.mergeKey}. */
  imports: Map<string, PyImport> = new Map()

  constructor({ path, settings }: PyFileArgs) {
    super({ path })

    // Each file is a module, also one that no other file imports.
    toModuleParts(path)

    this.settings = settings
  }

  override addImports(incoming: ImportBase[]): void {
    for (const entry of incoming) {
      if (!hasPyImportFields(entry)) {
        throw new Error(
          `Cannot add a ${entry.constructor.name} to '${this.path}': it is not a Python import`
        )
      }

      const specifiers = entry.specifiers.map(({ name, alias }) => ({
        name,
        alias: typeof alias === 'string' ? new Present(alias) : alias ?? nothing
      }))

      const importEntry = new PyImport(entry.module, specifiers, { deferred: entry.deferred })
      const key = importEntry.mergeKey()
      const existing = this.imports.get(key)

      this.imports.set(key, existing ? existing.merge(importEntry) : importEntry)
    }
  }

  /** Python output has no re-export of its own: a module imports a name to pass it on. */
  override addReExports(reExports: ReExportBase[]): void {
    if (reExports.length > 0) {
      throw new Error(`Cannot register a re-export into '${this.path}': Python has none`)
    }
  }

  override toString(): string {
    this.#assertOneBindingForEachName()

    const definitions = Array.from(this.index.definitions.values())
      .map(definition => definition.toString())
      .join('\n\n\n')

    const sections = [
      `${this.custom}`,
      this.#toImportGroup('future'),
      this.#toImportGroup('absolute'),
      this.#toImportGroup('relative')
    ].filter(section => section !== '')

    const header = sections.join('\n\n')

    const parts = [header, definitions, this.#toImportGroup('deferred')]

    return `${parts.filter(part => part !== '').join('\n\n\n')}\n`
  }

  /** The imports that render: every one but an import of this file from itself. */
  #toRenderedImports(): PyImport[] {
    return Array.from(this.imports.values()).filter(importEntry => importEntry.module !== this.path)
  }

  /** The sorted statements of one group. */
  #toImportGroup(group: PyImportGroup): string {
    return this.#toRenderedImports()
      .filter(importEntry => importEntry.group === group)
      .map(importEntry => importEntry.toStatement(this.path))
      .sort()
      .join('\n')
  }

  /** Throws when two imports, or an import and a definition, give the file one name. */
  #assertOneBindingForEachName(): void {
    const sources = new Map<string, string>(
      Array.from(this.index.definitions.values()).map(definition => [
        definition.identifier.name,
        'a definition of this file'
      ])
    )

    for (const importEntry of this.#toRenderedImports()) {
      for (const { name, alias } of importEntry.specifiers) {
        const bound = alias.valueOr(name)
        const source = `the import from '${importEntry.module}'`
        const existing = sources.get(bound)

        if (existing !== undefined && existing !== source) {
          throw new Error(
            `'${this.path}' binds the name '${bound}' twice: ${existing} and ${source}. ` +
              `Python keeps the last one. Import one of them with an alias, or give one another name.`
          )
        }

        sources.set(bound, source)
      }
    }
  }
}
