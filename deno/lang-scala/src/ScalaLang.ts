// No own-path export in @skmtc/core: Lang.
import type { Lang } from '@skmtc/core'
import invariant from 'tiny-invariant'
import { dirname } from '@std/path/posix/dirname'
import { ScalaFile } from '@/src/ScalaFile.ts'
import { ScalaDefinition } from '@/src/ScalaDefinition.ts'
import { ScalaImport } from '@/src/ScalaImport.ts'
import { ScalaIdentifier, isScalaIdentifier } from '@/src/ScalaIdentifier.ts'
import { toScalaEntityType } from '@/src/createIdentifier.ts'

/**
 * The Scala {@link Lang}: the static `lang` of
 * {@link import('@/src/ScalaSnippet.ts').ScalaSnippet}, which every class
 * built on it inherits. The engine reads it from the projection class and
 * reaches Scala only through these factories.
 *
 * A `description` is the comment above the declaration. With none, the
 * comment comes from the value
 * ({@link import('@/src/ScalaDefinition.ts').ScalaDocumented}). An
 * identifier has no `typeName` in Scala: the value writes each type.
 */
export const scala: Lang = {
  createFile: ({ path, settings }) => new ScalaFile({ path, settings }),

  toDefinition: ({ context, identifier, value, description }) => {
    invariant(
      isScalaIdentifier(identifier),
      `ScalaDefinition needs a ScalaIdentifier to render '${identifier.name}', got a foreign identifier`
    )

    return new ScalaDefinition({ context, identifier, value, description })
  },

  // The file that gets the import changes the export path into a package.
  toImport: ({ identifier, module }) => new ScalaImport({ module, names: [identifier.name] }),

  toIdentifier: ({ name, type, exported }) =>
    new ScalaIdentifier({ name, exported, type: toScalaEntityType(type) }),

  // A name is one definition in a package, and a folder is a package.
  toNameScope: ({ path }) => dirname(path)
}
