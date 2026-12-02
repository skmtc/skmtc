import { basename } from '@std/path/posix/basename'
import { dirname } from '@std/path/posix/dirname'
import { toWorkspacePath } from '@skmtc/core/toWorkspacePath'
import type { ClientSettings } from '@skmtc/core/Settings'
import { RubyName } from '@/src/RubyName.ts'

/** The module of a file whose folder has no name that Ruby can use. */
export const DEFAULT_NAMESPACE = 'Api'

/**
 * The folder of an export path inside the project: `models` for
 * `@/models/pet.rb`, and the empty string for a file at the top.
 */
export const toNamespaceFolder = (path: string): string => {
  const folder = dirname(toWorkspacePath(path))

  return folder === '.' ? '' : folder
}

/**
 * The module that the definitions of a file are in, from the folder of
 * the file: `./lib/pet_store` gives `PetStore`.
 *
 * Every file of one folder is in one module, so a file reads a constant
 * of another file of the folder by its name alone. A file at the top of
 * the project is in the folder that `settings.basePath` names. A folder
 * with no letter and no digit in its name gives {@link DEFAULT_NAMESPACE}.
 */
export const toNamespaceName = (path: string, settings: ClientSettings | undefined): string => {
  const folder = toNamespaceFolder(path) || toWorkspacePath(settings?.basePath ?? '')

  const name = new RubyName(basename(folder))

  return name.words.length === 0 ? DEFAULT_NAMESPACE : name.toConstant()
}
