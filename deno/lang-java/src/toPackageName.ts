import { dirname } from '@std/path/posix/dirname'
import { toWorkspacePath } from '@skmtc/core/toWorkspacePath'
import type { ClientSettings } from '@skmtc/core/Settings'
import { javaKeywords } from '@/src/keywords.ts'

/** The package of a file whose folders give no name that Java can use. */
export const DEFAULT_PACKAGE = 'api'

/**
 * The folder that Maven and Gradle keep Java sources in: `src/main/java`.
 * The folders below it are the package.
 */
export const SOURCE_ROOT = 'java'

/** The folder of an export path below `basePath`, or `''` for a file at the top. */
export const toPackageFolder = (path: string): string => {
  const folder = dirname(toWorkspacePath(path))

  return folder === '.' ? '' : folder
}

/** One folder as one part of a package name: lower case, with `_` for any other character. */
const toPackagePart = (folder: string): string => {
  const part = folder.toLowerCase().replaceAll(/[^a-z0-9_]/g, '_')

  return javaKeywords.has(part) || /^[0-9]/.test(part) ? `_${part}` : part
}

/**
 * The package of the file at an export path.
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
export const toPackageName = (path: string, settings: ClientSettings | undefined): string => {
  const folders = [
    ...toWorkspacePath(settings?.basePath ?? '').split('/'),
    ...toPackageFolder(path).split('/')
  ].filter(folder => folder !== '' && folder !== '.')

  const root = folders.lastIndexOf(SOURCE_ROOT)

  const parts = (root === -1 ? folders.slice(-1) : folders.slice(root + 1))
    .map(toPackagePart)
    .filter(part => /[a-z0-9]/.test(part))

  return parts.length === 0 ? DEFAULT_PACKAGE : parts.join('.')
}
