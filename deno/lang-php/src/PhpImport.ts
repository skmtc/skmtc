// No own-path export in core: ImportBase.
import { ImportBase } from '@skmtc/core'
import type { ClientSettings } from '@skmtc/core/Settings'
import { toNamespace } from '@/src/toNamespace.ts'

/**
 * The concise import form a PHP generator passes to `register`: the full
 * name of a class (`'JsonSerializable'`, `'GuzzleHttp\\Client'`), or
 * `{ name, alias }` for `use GuzzleHttp\Client as HttpClient;`. A class
 * that a generator declares itself in another file of the project is
 * `{ name, path }`: its short name, and the export path of its file.
 */
export type PhpImportArg = string | { name: string; path?: string; alias?: string }

/** Constructor arguments for {@link PhpImport}. */
export type PhpImportArgs = {
  /**
   * The name of the class. With no `path` it is the full name, with its
   * namespace and no leading backslash. With a `path` it is the short
   * name, and the namespace comes from the path.
   */
  name: string
  /** The export path of the project file that declares the class. */
  path?: string
  /** The name that the file reads the class by. */
  alias?: string
}

/**
 * PHP's import: one class, interface or enum, which a `use` line names.
 *
 * It has two forms:
 *
 * - the full name of a class (`'GuzzleHttp\\Client'`,
 *   `'JsonSerializable'`), which a generator registers for PHP's own
 *   classes and for a library;
 * - a short name and an export path (`'Order'` in `'@/Model/Order.php'`),
 *   which is a class of the project. The engine passes this form for a
 *   definition in another file. Its namespace comes from its path
 *   ({@link toNamespace}).
 *
 * A file reads a class of its own namespace with no `use` line, so
 * {@link import('@/src/PhpFile.ts').PhpFile} renders nothing for one.
 */
export class PhpImport extends ImportBase {
  name: string
  path: string | undefined
  alias: string | undefined

  constructor({ name, path, alias }: PhpImportArgs) {
    super()
    this.name = name
    this.path = path
    this.alias = alias
  }

  /** Build from the concise form a generator passes. */
  static fromConcise(argument: PhpImportArg): PhpImport {
    return new PhpImport(typeof argument === 'string' ? { name: argument } : argument)
  }

  /** The full name of the class, with no leading backslash: `GuzzleHttp\Client`. */
  toQualifiedName(settings: ClientSettings | undefined): string {
    const namespace = this.path === undefined ? '' : toNamespace(this.path, settings)

    return namespace === '' ? this.name : `${namespace}\\${this.name}`
  }

  /** One class under two aliases is two imports. */
  override mergeKey(): string {
    return `${this.path ?? ''} ${this.name} ${this.alias ?? ''}`
  }

  /** Two imports of one key are the same import. */
  override merge(_other: ImportBase): PhpImport {
    return this
  }

  /**
   * The `use` line of a class that is named in full. A class of the
   * project needs the settings of the run:
   * {@link import('@/src/PhpFile.ts').PhpFile} renders it.
   */
  override toString(): string {
    return new PhpUse({ name: this.toQualifiedName(undefined), alias: this.alias }).toString()
  }
}

/** Constructor arguments for {@link PhpUse}. */
export type PhpUseArgs = {
  /** The full name of the class, with no leading backslash. */
  name: string
  alias?: string
}

/** One `use` line: `use GuzzleHttp\Client;`, or `use GuzzleHttp\Client as HttpClient;`. */
export class PhpUse {
  name: string
  alias: string | undefined

  constructor({ name, alias }: PhpUseArgs) {
    this.name = name
    this.alias = alias
  }

  /** The namespace of the class: `GuzzleHttp`, or `''` for the global namespace. */
  get namespace(): string {
    return this.name.split('\\').slice(0, -1).join('\\')
  }

  toString(): string {
    return this.alias === undefined ? `use ${this.name};` : `use ${this.name} as ${this.alias};`
  }
}
