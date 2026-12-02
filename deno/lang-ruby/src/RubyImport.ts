// No own-path export in core for ImportBase.
import { ImportBase } from '@skmtc/core'
import { hasWorkspaceAnchor } from '@skmtc/core/normalizeWorkspacePath'
import { basename } from '@std/path/posix/basename'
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
  /** The constant that the file at `path` declares. A library has none. */
  name?: string
}

/**
 * Ruby's import. It has two forms:
 *
 * - a library, from the standard library or a gem, which the file loads
 *   at its top: `require "time"`;
 * - a constant of another file of the project, which Ruby loads the
 *   first time that code reads the constant:
 *   `autoload :Address, File.join(__dir__, "address.rb")`.
 *
 * `autoload` is used for a file of the project because two models can
 * refer to each other. Two files that `require` each other give a
 * warning, and the second one runs before the first is complete. An
 * `autoload` loads nothing until the constant is read, which is inside
 * a method, after both files are complete.
 *
 * The engine passes the second form for a definition in another file.
 */
export class RubyImport extends ImportBase {
  path: string
  name: string | undefined

  constructor({ path, name }: RubyImportArgs) {
    super()
    this.path = path
    this.name = name
  }

  /** Build from the concise form a generator passes. */
  static fromConcise(argument: RubyImportArg): RubyImport {
    return new RubyImport(typeof argument === 'string' ? { path: argument } : argument)
  }

  /** A path with a workspace anchor (`@/address.rb`) is a file of the project. */
  get group(): RubyImportGroup {
    return hasWorkspaceAnchor(this.path) ? 'project' : 'library'
  }

  /** What the file sorts its imports by: the path, then the name. */
  get sortKey(): string {
    return `${this.path} ${this.name ?? ''}`
  }

  /** One file can declare two constants, and each is an import of its own. */
  override mergeKey(): string {
    return `${this.name ?? ''} ${this.path}`
  }

  /** Two imports of one key are the same import. */
  override merge(_other: ImportBase): RubyImport {
    return this
  }

  /**
   * One line: `require "time"`, or an `autoload` of the constant from the
   * file, which is in the folder of the file that reads it.
   */
  override toString(): string {
    return this.name === undefined
      ? `require ${toStringLiteral(this.path)}`
      : `autoload ${new RubySymbol(this.name)}, File.join(__dir__, ${toStringLiteral(basename(this.path))})`
  }
}
