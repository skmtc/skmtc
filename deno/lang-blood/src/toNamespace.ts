import { basename } from '@std/path/posix/basename'
import { dirname } from '@std/path/posix/dirname'
import type { ClientSettings } from '@skmtc/core/Settings'
import { toWorkspacePath } from '@skmtc/core/toWorkspacePath'
import { bloodKeywords, bloodPackageNamespaces } from '@/src/keywords.ts'

/** The namespace of a file whose folder has no name that Blood can use. */
export const DEFAULT_NAMESPACE = 'api'

/**
 * The name in the `namespace` line of the file at `path`: the name of its
 * folder. A file at the top of the project is in the folder that
 * `settings.basePath` names.
 *
 * - `@/cake.blood`, with `settings.basePath` of `./cake-shop` → `cake_shop`
 * - `@/models/cake.blood` → `models`
 * - `@/cake.blood`, with no `basePath` → `api` ({@link DEFAULT_NAMESPACE})
 *
 * The name of a package gives the default too ({@link bloodPackageNamespaces}).
 */
export const toNamespace = (path: string, settings: ClientSettings | undefined): string => {
  const folder = dirname(toWorkspacePath(path))

  const name = basename(folder === '.' ? toWorkspacePath(settings?.basePath ?? '') : folder)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '_')

  const isFree = !bloodKeywords.has(name) && !bloodPackageNamespaces.has(name)

  return /^[a-z]/.test(name) && isFree ? name : DEFAULT_NAMESPACE
}
