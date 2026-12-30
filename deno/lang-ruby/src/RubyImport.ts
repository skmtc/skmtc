import { ImportBase } from '@skmtc/core/ImportBase'
import { type Maybe, nothing, Present } from '@skmtc/core/Nothing'
import { hasWorkspaceAnchor } from '@skmtc/core/normalizeWorkspacePath'
import { basename } from '@std/path/posix/basename'
import { RubyTopConstant } from '@/src/RubyConstant.ts'
import { RubySymbol } from '@/src/RubySymbol.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/**
 * The concise import form a Ruby generator passes to `register`: the
 * name of a library (`'time'`, `'faraday'`), or `{ path, name }` for a
 * constant that a file of the project declares.
 */
export type RubyImportArg = string | { path: string; name: string }

/** The two kinds of import: a library, and a file of the project. */
export type RubyImportGroup = 'library' | 'project'

/** Constructor arguments for {@link RubyImport}. */
export type RubyImportArgs = {
  path: string
  /** The constant that the file at `path` declares. A library has none: `nothing`. */
  name: Maybe<string>
}

/**
 * Ruby's import. It has two forms:
 *
 * - a library, from the standard library or a gem, which the file loads
 *   at its top: `require "time"` ({@link RubyRequire});
 * - a constant of another file of the project, which Ruby loads the
 *   first time that code reads the constant ({@link RubyAutoload}).
 *
 * `autoload` is used for a file of the project because two models can
 * refer to each other. Two files that `require` each other give a
 * warning, and the second one runs before the first is complete. An
 * `autoload` loads nothing until the constant is read, which is inside
 * a method, after both files are complete.
 *
 * The engine passes the second form for a definition in another file.
 * {@link import('@/src/RubyFile.ts').RubyFile} writes each `autoload`
 * in the module of the constant, with the path from its own folder.
 */
export class RubyImport extends ImportBase {
  path: string
  /** `nothing` for a library. */
  name: Maybe<string>

  constructor({ path, name }: RubyImportArgs) {
    super()
    this.path = path
    this.name = name
  }

  /** Build from the concise form a generator passes. */
  static fromConcise(argument: RubyImportArg): RubyImport {
    return typeof argument === 'string'
      ? new RubyImport({ path: argument, name: nothing })
      : new RubyImport({ path: argument.path, name: new Present(argument.name) })
  }

  /** A path with a workspace anchor (`@/address.rb`) is a file of the project. */
  get group(): RubyImportGroup {
    return hasWorkspaceAnchor(this.path) ? 'project' : 'library'
  }

  /** What the file sorts its imports by: the path, then the name. */
  get sortKey(): string {
    return `${this.path} ${this.name}`
  }

  /** One file can declare two constants, and each is an import of its own. */
  override mergeKey(): string {
    return `${this.name} ${this.path}`
  }

  /** Two imports of one key are the same import. */
  override merge(_other: ImportBase): RubyImport {
    return this
  }

  /**
   * One line: the `require` of a library, or the `autoload` of a
   * constant from a file in the folder of the file that reads it.
   */
  override toString(): string {
    const line = this.name
      .map(name => new RubyAutoload({ name, path: basename(this.path) }))
      .valueOrElse(() => new RubyRequire(this.path))

    return `${line}`
  }
}

/** The line that loads a library: `require "time"`. */
export class RubyRequire {
  library: string

  constructor(library: string) {
    this.library = library
  }

  toString(): string {
    return `require ${toStringLiteral(this.library)}`
  }
}

/** Constructor arguments for {@link RubyAutoload}. */
export type RubyAutoloadArgs = {
  /** The constant that the file declares. */
  name: string
  /** The path of the file, from the folder of the file that holds the line. */
  path: string
}

/**
 * The line that names the file of a constant, which Ruby loads on the
 * first read of the constant:
 * `autoload :Address, ::File.expand_path("address.rb", __dir__)`.
 */
export class RubyAutoload {
  symbol: RubySymbol
  file: RubyTopConstant
  path: string

  constructor({ name, path }: RubyAutoloadArgs) {
    this.symbol = new RubySymbol(name)
    this.file = new RubyTopConstant('File')
    this.path = path
  }

  toString(): string {
    return `autoload ${this.symbol}, ${this.file}.expand_path(${toStringLiteral(this.path)}, __dir__)`
  }
}
