import { dirname } from '@std/path/posix/dirname'
// No own-path export in core: matchPackage.
import { matchPackage } from '@skmtc/core'
import type { ClientSettings } from '@skmtc/core/Settings'
import { toWorkspacePath } from '@skmtc/core/toWorkspacePath'

/** One part of a namespace: a PHP name. */
const NAMESPACE_PART = /^[\p{L}_][\p{L}\p{Nd}_]*$/u

/**
 * The folders of the file at `path`, below `root`: `[]` for a file in
 * `root` itself.
 */
const toFolders = (path: string, root: string): string[] =>
  dirname(toWorkspacePath(path)).slice(root.length).split('/').filter(folder =>
    folder !== '' && folder !== '.'
  )

/**
 * The namespace of the file at `path`: `Acme\Shop\Model`, or `''` for the
 * global namespace.
 *
 * PSR-4 gives one folder to a namespace prefix, and each folder below it
 * is one more part of the namespace. `settings.packages` says which folder
 * has which prefix:
 *
 * ```json
 * { "packages": [{ "rootPath": "src", "moduleName": "Acme\\Shop" }] }
 * ```
 *
 * - `@/src/Model/Order.php` → `Acme\Shop\Model`
 * - `@/src/Order.php` → `Acme\Shop`
 *
 * A file that is in no package gets its namespace from its folders below
 * `basePath`: `@/Model/Order.php` → `Model`. A file at the top is then in
 * the global namespace, and has no `namespace` line.
 *
 * @throws {Error} When a folder of the path is not a PHP name. The folder
 *   would not be the part of the namespace that PSR-4 reads from it.
 */
export const toNamespace = (path: string, settings: ClientSettings | undefined): string => {
  const { innermost } = matchPackage({ path, packages: settings?.packages }) ?? {}

  const prefix = (innermost?.moduleName ?? '').split('\\').filter(part => part !== '')
  const folders = toFolders(path, innermost?.rootPath ?? '')

  const unnamed = folders.find(folder => !NAMESPACE_PART.test(folder))

  if (unnamed !== undefined) {
    throw new Error(
      `Export path '${path}' cannot be a PHP file: PSR-4 reads each folder as a part of the ` +
        `namespace, and '${unnamed}' is not a PHP name. Give the folder a name of letters, ` +
        `digits and '_' in toExportPath.`
    )
  }

  return [...prefix, ...folders].join('\\')
}
