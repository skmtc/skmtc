import { dirname } from '@std/path/posix/dirname'
import { toWorkspacePath } from '@skmtc/core/toWorkspacePath'
import type { ClientSettings } from '@skmtc/core/Settings'
import { CsName } from '@/src/CsName.ts'

/** The namespace of a project whose `basePath` has no folder name that C# can use. */
export const DEFAULT_NAMESPACE = 'Api'

/**
 * The folder that holds the file at `path`, below `basePath`: `''` for a
 * file at the top. Every file of one folder is in one namespace.
 */
export const toNamespaceFolder = (path: string): string => {
  const folder = dirname(toWorkspacePath(path))

  return folder === '.' ? '' : folder
}

/**
 * The namespace of the file at `path`.
 *
 * C# names a namespace after the project and the folders of the file,
 * each in Pascal case:
 *
 * - `@/Pet.cs`, with `settings.basePath` of `./src/pet-store` → `PetStore`
 * - `@/Models/Pet.cs`, with the same `basePath` → `PetStore.Models`
 * - `@/Pet.cs`, with no `basePath` → `Api` ({@link DEFAULT_NAMESPACE})
 *
 * The first part is the last folder of `settings.basePath`: point it at
 * the folder of the C# project. A namespace does not have to match a
 * folder, so the default is a correct program.
 */
export const toNamespaceName = (path: string, settings: ClientSettings | undefined): string => {
  const root = new CsName(toWorkspacePath(settings?.basePath ?? '').split('/').at(-1) ?? '')

  return [root.words.length === 0 ? DEFAULT_NAMESPACE : root.toPascal()]
    .concat(
      toNamespaceFolder(path)
        .split('/')
        .filter(folder => folder !== '')
        .map(folder => new CsName(folder).toPascal())
    )
    .join('.')
}
