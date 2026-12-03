import { basename } from '@std/path/posix/basename'
import { dirname } from '@std/path/posix/dirname'
import { toWorkspacePath } from '@skmtc/core/toWorkspacePath'
import type { ClientSettings } from '@skmtc/core/Settings'
import { RubyName } from '@/src/RubyName.ts'

/** The root module of a project whose folder has no name that Ruby can use. */
export const DEFAULT_NAMESPACE = 'Api'

/**
 * The root module of a project, from the folder that `settings.basePath`
 * names: `./lib/pet_store` gives `PetStore`. A folder with no letter and
 * no digit in its name gives {@link DEFAULT_NAMESPACE}.
 */
export class RubyRootNamespace {
  name: string

  constructor(settings: ClientSettings | undefined) {
    const folder = new RubyName(basename(toWorkspacePath(settings?.basePath ?? '')))

    this.name = folder.words.length === 0 ? DEFAULT_NAMESPACE : folder.toConstant()
  }
}

/**
 * The modules of a file below the root module, from the folders of its
 * export path: `@/models/pet.rb` is in `Models`, and a file at the top
 * of the project is in the root module itself.
 *
 * Every file of one folder is in one module. So a file reads a constant
 * of its own folder by its name alone, and a constant of another folder
 * through the modules of that folder
 * ({@link import('@/src/RubyConstant.ts').RubyConstantRef}).
 */
export class RubyNamespace {
  /** The folder inside the project: `models`, or the empty string for the top. */
  folder: string
  /** The modules below the root module, from the outside in: `['Models']`. */
  names: string[]

  constructor(path: string) {
    const folder = dirname(toWorkspacePath(path))

    this.folder = folder === '.' ? '' : folder

    this.names = this.folder
      .split('/')
      .filter(segment => segment !== '')
      .map(segment => new RubyName(segment).toConstant())
  }
}
