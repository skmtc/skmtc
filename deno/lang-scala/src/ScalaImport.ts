import { ImportBase } from '@skmtc/core/ImportBase'
import { ScalaList } from '@/src/ScalaList.ts'

/** The name that imports every member of a package: `import io.circe.syntax.*`. */
export const WILDCARD = '*'

/** Constructor arguments for {@link ScalaImport}. */
export type ScalaImportArgs = {
  module: string
  names: string[]
}

/**
 * The fields of a {@link ScalaImport}, as an import from another copy of
 * this package has them. A bundle can hold two versions of the package,
 * and an `instanceof` test is then false for an import that is a Scala
 * import.
 */
export type ScalaImportFields = {
  module: string
  names: string[]
}

/** Whether an import of any language has the fields of a Scala import. */
export const hasScalaImportFields = (entry: object): entry is ScalaImportFields =>
  'module' in entry && typeof entry.module === 'string' && 'names' in entry &&
  Array.isArray(entry.names)

/**
 * Scala's import: the names that a file reads from one package.
 *
 * The `module` has two forms:
 *
 * - a package (`'io.circe'`), which a generator registers for a library;
 * - an export path (`'@/Pet.scala'`), which is a file of the project. The
 *   engine passes this form for a definition in another file.
 *   {@link import('@/src/ScalaFile.ts').ScalaFile} changes it into the
 *   package of that file, and renders nothing when the two files are in
 *   one package: a file reads a name of its own package with no import.
 *
 * A name is the name of a member (`'Decoder'`) or {@link WILDCARD}.
 */
export class ScalaImport extends ImportBase {
  module: string
  names: string[]
  /**
   * What follows the package: `*`, one name, or the names in braces. Each
   * name is in it once, and the names are sorted. A wildcard imports every
   * name, so the other names are not written beside it.
   */
  selector: string | ScalaSelectors

  constructor({ module, names }: ScalaImportArgs) {
    super()
    this.module = module
    this.names = names

    const unique = Array.from(new Set(names)).toSorted()
    const [first] = unique

    this.selector = unique.includes(WILDCARD)
      ? WILDCARD
      : unique.length === 1
      ? first
      : new ScalaSelectors(unique)
  }

  /** One package is one import. */
  override mergeKey(): string {
    return this.module
  }

  /** Two imports of one package are one import of the names of both. */
  override merge(other: ImportBase): ScalaImport {
    const names = hasScalaImportFields(other) ? other.names : []

    return new ScalaImport({ module: this.module, names: [...this.names, ...names] })
  }

  /** One import: `import io.circe.Json`, `import io.circe.{Decoder, Encoder}` or `import io.circe.syntax.*`. */
  override toString(): string {
    return `import ${this.module}.${this.selector}`
  }
}

/** More than one name of a package, in braces: `{Decoder, Encoder}`. */
class ScalaSelectors {
  names: ScalaList

  constructor(names: string[]) {
    this.names = ScalaList.toArguments(names)
  }

  toString(): string {
    return `{${this.names}}`
  }
}
