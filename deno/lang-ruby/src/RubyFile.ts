import { List } from '@skmtc/core/List'
import { type Maybe, nothing } from '@skmtc/core/Nothing'
import { CodeFileBase } from '@skmtc/core/CodeFileBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import { FileIndex } from '@skmtc/core/FileIndex'
import type { ImportBase } from '@skmtc/core/ImportBase'
import type { ReExportBase } from '@skmtc/core/ReExportBase'
import type { ClientSettings } from '@skmtc/core/Settings'
import type { Stringable } from '@skmtc/core/Stringable'
import { toWorkspacePath } from '@skmtc/core/toWorkspacePath'
import { dirname } from '@std/path/posix/dirname'
import { relative } from '@std/path/posix/relative'
import { RubyBody } from '@/src/RubyBody.ts'
import { RubyIdentifier } from '@/src/RubyIdentifier.ts'
import { RubyAutoload, RubyImport, RubyRequire } from '@/src/RubyImport.ts'
import { RubyNamespace, RubyRootNamespace } from '@/src/RubyNamespace.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** Constructor arguments for {@link RubyFile}: the `Lang.createFile` shape. */
export type RubyFileArgs = {
  path: WorkspacePath
  settings: ClientSettings | undefined
}

/**
 * The fields of a {@link RubyImport}, as an import from another copy of
 * this package has them. A bundle can hold two versions of the package,
 * and an `instanceof` test is then false for an import that is a Ruby
 * import.
 */
type RubyImportFields = {
  path: string
  name?: string
}

const hasRubyImportFields = (entry: object): entry is RubyImportFields =>
  'path' in entry && typeof entry.path === 'string'

/**
 * Ruby's code file: one file of a module.
 *
 * It renders, in this order, with a blank line between the parts:
 *
 * 1. The magic comment that makes each string literal of the file
 *    frozen. Ruby reads it in the first comment of a file only.
 * 2. `custom`, the leading content of the file. With none, it is the
 *    line that says the file is generated.
 * 3. A `require` for each library, sorted.
 * 4. The root module ({@link RubyRootNamespace}). In it, for each other
 *    folder that the file reads a constant from: the module of the
 *    folder, with an `autoload` for each constant. Then the module of
 *    the file's own folder ({@link RubyNamespace}), with its `autoload`
 *    lines and the definitions, in the order they were added.
 *
 * ```ruby
 * module PetStore
 *   module Models
 *     autoload :Pet, ::File.expand_path("models/pet.rb", __dir__)
 *   end
 *
 *   class PetsService
 *     …
 *   end
 * end
 * ```
 */
export class RubyFile extends CodeFileBase {
  root: RubyRootNamespace
  namespace: RubyNamespace

  /** The definitions of the file, by name. The first one of a name stays. */
  index: FileIndex<DefinitionBase> = new FileIndex<DefinitionBase>({
    typeOf: identifier => (identifier instanceof RubyIdentifier ? identifier.type : undefined)
  })

  /** Imports by {@link RubyImport.mergeKey}. */
  imports: Map<string, RubyImport> = new Map()

  constructor({ path, settings }: RubyFileArgs) {
    super({ path })

    this.root = new RubyRootNamespace(settings)
    this.namespace = new RubyNamespace(path)
  }

  override addImports(incoming: ImportBase[]): void {
    for (const entry of incoming) {
      if (!hasRubyImportFields(entry)) {
        throw new Error(
          `Cannot add a ${entry.constructor.name} to '${this.path}': it is not a Ruby import`
        )
      }

      const importEntry = new RubyImport({ path: entry.path, name: entry.name })

      this.imports.set(importEntry.mergeKey(), importEntry)
    }
  }

  /** Ruby has no re-export. */
  override addReExports(reExports: ReExportBase[]): void {
    if (reExports.length > 0) {
      throw new Error(`Cannot register a re-export into '${this.path}': Ruby has none`)
    }
  }

  override toString(): string {
    const imports = Array.from(this.imports.values()).toSorted(
      (first, second) =>
        Number(first.sortKey > second.sortKey) - Number(first.sortKey < second.sortKey)
    )

    const project = imports.filter(importEntry => importEntry.group === 'project')

    const namespaces = new Map(
      project
        .map(({ path }) => new RubyNamespace(path))
        .map((namespace): [string, RubyNamespace] => [namespace.folder, namespace])
    )

    namespaces.delete(this.namespace.folder)

    const header = new RubyFileHeader({
      custom: this.custom,
      requires: imports
        .filter(importEntry => importEntry.group === 'library')
        .map(({ path }) => new RubyRequire(path))
    })

    const others = Array.from(namespaces.values()).map(
      namespace =>
        new RubyFolderStatements({ namespace, imports: project, definitions: [], path: this.path })
    )

    const own = new RubyFolderStatements({
      namespace: this.namespace,
      imports: project,
      definitions: Array.from(this.index.definitions.values()),
      path: this.path
    })

    const body = new RubyBody([...others.flatMap(({ statements }) => statements), ...own.statements])

    return `${header}

module ${this.root.name}${body}
`
  }
}

type RubyFolderStatementsArgs = {
  /** The folder of the constants. */
  namespace: RubyNamespace
  /** The imports of the file that name a file of the project. */
  imports: RubyImport[]
  /** The definitions of the folder: those of the file, for its own folder. */
  definitions: Stringable[]
  /** The path of the file that holds the statements. */
  path: string
}

/**
 * What one folder gives to a file: the `autoload` lines of its
 * constants, and then the definitions, inside the modules of the folder.
 * The top folder has no module below the root, so its statements stand
 * in the root module.
 */
class RubyFolderStatements {
  statements: (Stringable | Maybe<Stringable>)[]

  constructor({ namespace, imports, definitions, path }: RubyFolderStatementsArgs) {
    const folder = dirname(toWorkspacePath(path))

    const autoloads = imports
      .filter(importEntry => new RubyNamespace(importEntry.path).folder === namespace.folder)
      .map(
        ({ path: importPath, name = '' }) =>
          new RubyAutoload({ name, path: relative(folder, toWorkspacePath(importPath)) })
      )

    const statements: (Stringable | Maybe<Stringable>)[] = [
      autoloads.length === 0 ? nothing : new List(autoloads, '\n'),
      ...definitions
    ]

    const [name, ...rest] = namespace.names

    this.statements =
      name === undefined ? statements : [new RubyModules({ name, rest, statements })]
  }
}

type RubyFileHeaderArgs = {
  custom: Stringable | undefined
  requires: RubyRequire[]
}

/**
 * The top of a file: the magic comment, the leading content, and a
 * `require` for each library.
 */
class RubyFileHeader {
  frozen: RubyFrozenStringLiteral
  /** The leading content of the file, or the line that says the file is generated. */
  notice: Stringable
  /** `undefined` for a file that loads no library. */
  requires: List<RubyRequire> | undefined

  constructor({ custom, requires }: RubyFileHeaderArgs) {
    this.frozen = new RubyFrozenStringLiteral()
    this.notice = custom ?? new RubyGeneratedNotice()
    this.requires = requires.length === 0 ? undefined : new List(requires, '\n')
  }

  toString(): string {
    return this.requires === undefined
      ? `${this.frozen}

${this.notice}`
      : `${this.frozen}

${this.notice}

${this.requires}`
  }
}

/**
 * The magic comment that makes each string literal of a file frozen.
 * Ruby reads it in the first comment of a file only.
 */
export class RubyFrozenStringLiteral {
  toString(): string {
    return '# frozen_string_literal: true'
  }
}

/** The line that says a file is generated. */
export class RubyGeneratedNotice {
  toString(): string {
    return '# Code generated by Skmtc. DO NOT EDIT.'
  }
}

type RubyModulesArgs = {
  /** The outer module. */
  name: string
  /** The modules inside it, from the outside in. */
  rest: string[]
  statements: (Stringable | Maybe<Stringable>)[]
}

/**
 * Statements inside the modules of a folder, one module inside the
 * other:
 *
 * ```ruby
 * module Models
 *   autoload :Pet, ::File.expand_path("pet.rb", __dir__)
 * end
 * ```
 */
class RubyModules {
  name: string
  body: RubyBody

  constructor({ name, rest, statements }: RubyModulesArgs) {
    const [next, ...inner] = rest

    this.name = name

    this.body = new RubyBody(
      next === undefined ? statements : [new RubyModules({ name: next, rest: inner, statements })]
    )
  }

  toString(): string {
    return `module ${this.name}${this.body}`
  }
}
