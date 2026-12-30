import { ImportBase } from '@skmtc/core/ImportBase'
import type { Maybe } from '@skmtc/core/Nothing'

/**
 * The concise import form a Java generator passes to `register`: the full
 * name of a type, `'java.util.List'`.
 */
export type JavaImportArg = string

/** Constructor arguments for {@link JavaImport}. */
export type JavaImportArgs = {
  name: string
  /** The export path of the file that declares the type, or `nothing` for a type of a library. */
  path: Maybe<string>
}

/**
 * Java's import: one type, by its full name.
 *
 * ```java
 * import java.util.List;
 * ```
 *
 * It has two forms:
 *
 * - `name` with no `path` is the full name of a type of a library
 *   (`'java.util.List'`), which a generator registers.
 * - `name` with `path` is a definition of the project: its simple name
 *   (`'Order'`) and the export path of its file (`'@/Order.java'`). The
 *   engine passes this form for a definition in another file.
 *   {@link import('@/src/JavaFile.ts').JavaFile} gives it the package of
 *   that file, and leaves it out when the two files are in one package:
 *   a file reads a type of its own package with no import.
 *
 * Java has no alias for an import. Two types of one simple name cannot
 * both be imported into a file.
 */
export class JavaImport extends ImportBase {
  name: string
  path: Maybe<string>

  constructor({ name, path }: JavaImportArgs) {
    super()
    this.name = name
    this.path = path
  }

  /** One type in one file is one import. */
  override mergeKey(): string {
    return `${this.path} ${this.name}`
  }

  /** Two imports of one key are the same import. */
  override merge(_other: ImportBase): JavaImport {
    return this
  }

  /** One import line: `import java.util.List;`. */
  override toString(): string {
    return `import ${this.name};`
  }
}
