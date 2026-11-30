import { CodeFileBase, FileIndex } from '@skmtc/core'
import type { ClientSettings, DefinitionBase, ImportBase, ReExportBase } from '@skmtc/core'
import { PyImport, type PyImportGroup } from '@/src/PyImport.ts'
import { PyIdentifier } from '@/src/PyIdentifier.ts'

/** Constructor arguments for {@link PyFile}: the `Lang.createFile` shape. */
export type PyFileArgs = {
  path: string
  settings: ClientSettings | undefined
}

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
 */
export class PyFile extends CodeFileBase {
  settings: ClientSettings | undefined

  /** The definitions of the module, by name. The first one of a name stays. */
  index = new FileIndex<DefinitionBase>({
    typeOf: identifier => (identifier instanceof PyIdentifier ? identifier.type : undefined)
  })

  /** Imports by {@link ImportBase.mergeKey}. */
  imports: Map<string, ImportBase> = new Map()

  constructor({ path, settings }: PyFileArgs) {
    super({ path })
    this.settings = settings
  }

  override addImports(incoming: ImportBase[]): void {
    for (const importEntry of incoming) {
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
    const definitions = Array.from(this.index.definitions.values())
      .map(definition => definition.toString())
      .join('\n\n\n')

    const sections = [
      this.custom === undefined ? '' : `${this.custom}`,
      this.#toImportGroup('future'),
      this.#toImportGroup('absolute'),
      this.#toImportGroup('relative')
    ].filter(section => section !== '')

    const header = sections.join('\n\n')

    const parts = [header, definitions, this.#toImportGroup('deferred')]

    return `${parts.filter(part => part !== '').join('\n\n\n')}\n`
  }

  /** The sorted statements of one group. An import of this file from itself is left out. */
  #toImportGroup(group: PyImportGroup): string {
    return Array.from(this.imports.values())
      .filter((importEntry): importEntry is PyImport => importEntry instanceof PyImport)
      .filter(importEntry => importEntry.group === group && importEntry.module !== this.path)
      .map(importEntry => importEntry.toStatement(this.path))
      .sort()
      .join('\n')
  }
}
