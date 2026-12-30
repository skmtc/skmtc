import { ImportBase } from '@skmtc/core/ImportBase'
import { Maybe, nothing } from '@skmtc/core/Nothing'
import { type RunSettings, toRunSettings } from '@skmtc/core/Settings'
import { PhpClassName } from '@/src/PhpClassName.ts'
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
  /** The export path of the project file that declares the class, or `nothing` for a class that is named in full. */
  path: Maybe<string>
  /** The name that the file reads the class by, or `nothing` for its own name. */
  alias: Maybe<string>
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
  /** `nothing` for a class that is named in full. */
  path: Maybe<string>
  /** `nothing` for a class that the file reads by its own name. */
  alias: Maybe<string>

  constructor({ name, path, alias }: PhpImportArgs) {
    super()
    this.name = name
    this.path = path
    this.alias = alias
  }

  /** Build from the concise form a generator passes. */
  static fromConcise(argument: PhpImportArg): PhpImport {
    return typeof argument === 'string'
      ? new PhpImport({ name: argument, path: nothing, alias: nothing })
      : new PhpImport({
        name: argument.name,
        path: Maybe.fromUndefined(argument.path),
        alias: Maybe.fromUndefined(argument.alias),
      })
  }

  /** The full name of the class: `GuzzleHttp\Client`. */
  toClassName(settings: RunSettings): PhpClassName {
    return this.path
      .map((path) =>
        new PhpClassName({ namespace: toNamespace(path, settings), short: this.name })
      )
      .valueOrElse(() => PhpClassName.parse(this.name))
  }

  /** One class under two aliases is two imports. */
  override mergeKey(): string {
    return [this.path, this.name, this.alias].join(' ')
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
    return `${new PhpUse({ className: this.toClassName(toRunSettings(undefined)), alias: this.alias })}`
  }
}

/** Constructor arguments for {@link PhpUse}. */
export type PhpUseArgs = {
  className: PhpClassName
  /** The name that the file reads the class by, or `nothing` for its own name. */
  alias: Maybe<string>
}

/** The name that a file gives to a class: the ` as HttpClient` of a `use` line. */
export class PhpAlias {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return ` as ${this.name}`
  }
}

/** One `use` line: `use GuzzleHttp\Client;`, or `use GuzzleHttp\Client as HttpClient;`. */
export class PhpUse {
  className: PhpClassName
  alias: Maybe<PhpAlias>

  constructor({ className, alias }: PhpUseArgs) {
    this.className = className
    this.alias = alias.map((name) => new PhpAlias(name))
  }

  /** The name that the code of the file reads the class by: `HttpClient`. */
  get binding(): string {
    return this.alias.map(({ name }) => name).valueOr(this.className.short)
  }

  toString(): string {
    return `use ${this.className}${this.alias};`
  }
}
