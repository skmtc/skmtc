import type { Lang } from '@skmtc/core/Lang'
import { nothing } from '@skmtc/core/Nothing'
import invariant from 'npm:tiny-invariant@1.3.3'
import { dirname } from '@std/path/posix/dirname'
import { GoFile } from '@/src/GoFile.ts'
import { GoDefinition } from '@/src/GoDefinition.ts'
import { GoImport } from '@/src/GoImport.ts'
import { GoIdentifier, isGoIdentifier } from '@/src/GoIdentifier.ts'
import { toGoEntityType } from '@/src/createIdentifier.ts'

/**
 * The Go {@link Lang}: the static `lang` of
 * {@link import('@/src/GoSnippet.ts').GoSnippet}, which every class built on it
 * inherits. The engine reads it from the projection class and reaches Go
 * only through these four factories.
 *
 * `noExport` has no Go form: a name that is not exported starts with a
 * lower-case letter, which is the generator's naming rule. A
 * `description` is the comment above the declaration. With none, the
 * comment comes from the value
 * ({@link import('@skmtc/core/Documented').Documented}).
 */
export const go: Lang = {
  createFile: ({ path, settings }) => new GoFile({ path, settings }),

  toDefinition: ({ context, identifier, value, description }) => {
    invariant(
      isGoIdentifier(identifier),
      `GoDefinition needs a GoIdentifier to render '${identifier.name}', got a foreign identifier`
    )

    return new GoDefinition({
      context,
      identifier,
      value,
      description
    })
  },

  // Go imports a package and never a name, so the identifier is not read.
  toImport: ({ module }) => new GoImport({ path: module, alias: nothing }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new GoIdentifier({ name, typeName, exported, type: toGoEntityType(type) }),

  // A name is one definition in a package, which is a folder.
  toNameScope: ({ path }) => dirname(path)
}
