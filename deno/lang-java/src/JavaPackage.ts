import { dirname } from '@std/path/posix/dirname'
import { toWorkspacePath } from '@skmtc/core/toWorkspacePath'
import type { ClientSettings } from '@skmtc/core/Settings'
import { JavaList } from '@/src/JavaList.ts'
import { javaKeywords } from '@/src/keywords.ts'

/** The package of a file whose folders give no name that Java can use. */
export const DEFAULT_PACKAGE = 'api'

/**
 * The folder that Maven and Gradle keep Java sources in: `src/main/java`.
 * The folders below it are the package.
 */
export const SOURCE_ROOT = 'java'

/** Arguments for {@link JavaPackage}. */
export type JavaPackageArgs = {
  /** The export path of a file. */
  path: string
  settings: ClientSettings | undefined
}

/**
 * The package of the file at an export path: `com.acme.pets`.
 *
 * A Java package is the path of its folder below the source root. The
 * folders of the file are those of `settings.basePath`, then those of the
 * export path:
 *
 * - With a folder named `java` among them (`./src/main/java/com/acme/pets`),
 *   the package is the folders below the last one: `com.acme.pets`.
 * - With none (`./pets`), it is the last folder: `pets`.
 * - With no folder that Java can name, it is {@link DEFAULT_PACKAGE}.
 */
export class JavaPackage {
  parts: JavaList<JavaPackagePart>

  constructor({ path, settings }: JavaPackageArgs) {
    const folders = [
      ...toWorkspacePath(settings?.basePath ?? '').split('/'),
      ...dirname(toWorkspacePath(path)).split('/')
    ].filter(folder => folder !== '' && folder !== '.')

    const root = folders.lastIndexOf(SOURCE_ROOT)

    this.parts = new JavaList(
      folders
        .slice(root === -1 ? -1 : root + 1)
        .map(folder => new JavaPackagePart(folder))
        .filter(part => part.hasName),
      { separator: '.' }
    )
  }

  toString(): string {
    return this.parts.values.length === 0 ? DEFAULT_PACKAGE : `${this.parts}`
  }
}

/**
 * One folder as one part of a package name: lower case, with `_` for any
 * character that Java does not take. A reserved word and a part with a
 * digit first get `_` in front.
 */
export class JavaPackagePart {
  text: string
  /** Whether the folder has a letter or a digit. A folder with none is no part of the name. */
  hasName: boolean

  constructor(folder: string) {
    this.text = folder.toLowerCase().replaceAll(/[^a-z0-9_]/g, '_')
    this.hasName = /[a-z0-9]/.test(this.text)
  }

  toString(): string {
    return javaKeywords.has(this.text) || /^[0-9]/.test(this.text) ? `_${this.text}` : this.text
  }
}
