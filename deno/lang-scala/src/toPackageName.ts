import { dirname } from '@std/path/posix/dirname'
import { toWorkspacePath } from '@skmtc/core/toWorkspacePath'
import type { ClientSettings } from '@skmtc/core/Settings'
import { scalaKeywords } from '@/src/keywords.ts'

/** The package of a file when no folder gives it a name. */
export const DEFAULT_PACKAGE = 'api'

/**
 * A folder that build tools read as the root of the Scala sources:
 * `src/main/scala`, `src/main/scala-3`. The packages start below it.
 */
const SOURCE_ROOT = /^scala(-.*)?$/

/** A part of a package name that Scala reads with no backticks. */
const PLAIN_PART = /^[a-z][a-z0-9_]*$/

/**
 * The folder that holds the file at `path`, below `basePath`: `''` for a
 * file at the top. Every file of one folder is in one package.
 */
export const toPackageFolder = (path: string): string => {
  const folder = dirname(toWorkspacePath(path))

  return folder === '.' ? '' : folder
}

/**
 * The name in the `package` line of the file at `path`: one part for each
 * folder, from the root of the Scala sources down to the file.
 *
 * `'@/'` is `settings.basePath`. The root of the sources is the last
 * folder of `basePath` that is named `scala` or `scala-…`, as sbt, Mill
 * and Maven lay a project out:
 *
 * - `@/Pet.scala`, with a `basePath` of `./src/main/scala/com/acme/petstore`
 *   → `com.acme.petstore`
 * - `@/models/Pet.scala`, with the same `basePath` →
 *   `com.acme.petstore.models`
 * - `@/Pet.scala`, with a `basePath` of `./src/main/scala` → `''`: the file
 *   has no `package` line
 *
 * A `basePath` with no such folder gives its last folder as the first
 * part, and {@link DEFAULT_PACKAGE} when it has none:
 *
 * - `@/Pet.scala`, with a `basePath` of `./pet-store` → `petstore`
 * - `@/models/Pet.scala`, with no `basePath` → `api.models`
 *
 * Scala does not need a package to have the name of its folder, so each
 * of these is a correct program. A part is the name of its folder in
 * lower case, with no character that is not a letter, a digit or an
 * underscore. A part that is a keyword or starts with a digit is in
 * backticks.
 */
export const toPackageName = (path: string, settings: ClientSettings | undefined): string => {
  const base = toWorkspacePath(settings?.basePath ?? '').split('/')
  const root = base.findLastIndex((folder) => SOURCE_ROOT.test(folder))

  const folders = [
    ...(root === -1 ? [base.at(-1) || DEFAULT_PACKAGE] : base.slice(root + 1)),
    ...toPackageFolder(path).split('/'),
  ]

  return folders
    .map((folder) => folder.toLowerCase().replaceAll(/[^a-z0-9_]/g, ''))
    .filter((part) => part !== '')
    .map((part) => (PLAIN_PART.test(part) && !scalaKeywords.has(part) ? part : `\`${part}\``))
    .join('.')
}
