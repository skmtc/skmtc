// No own-path export in core for Lang.
import type { Lang } from '@skmtc/core'
import { SwiftFile } from '@/src/SwiftFile.ts'
import { SwiftDefinition } from '@/src/SwiftDefinition.ts'
import { SwiftImport } from '@/src/SwiftImport.ts'
import { SwiftIdentifier, isSwiftIdentifier } from '@/src/SwiftIdentifier.ts'
import { toSwiftEntityType } from '@/src/createIdentifier.ts'

/**
 * The name scope of every Swift file: the module. The engine does not
 * know which folders are one module, so the files of a project are one.
 */
export const MODULE_SCOPE = 'module'

/**
 * The Swift {@link Lang}: the static `lang` of
 * {@link import('@/src/SwiftSnippet.ts').SwiftSnippet}, which every class
 * built on it inherits. The engine reads it from the projection class and
 * reaches Swift only through these factories.
 *
 * A `description` is the comment above the declaration. With none, the
 * comment comes from the value
 * ({@link import('@/src/SwiftDefinition.ts').SwiftDocumented}).
 */
export const swift: Lang = {
  createFile: ({ path }) => new SwiftFile({ path }),

  toDefinition: ({ context, identifier, value, description }) => {
    if (!isSwiftIdentifier(identifier)) {
      throw new Error(
        `SwiftDefinition needs a SwiftIdentifier to render '${identifier.name}', got a foreign identifier`
      )
    }

    return new SwiftDefinition({ context, identifier, value, description })
  },

  // Swift imports a module and never a name, so the identifier is not read.
  toImport: ({ module }) => new SwiftImport({ module }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new SwiftIdentifier({ name, typeName, exported, type: toSwiftEntityType(type) }),

  // A name is one definition in a module, in any file and any folder of it.
  toNameScope: () => MODULE_SCOPE
}
