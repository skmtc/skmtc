// No own-path export in core: Lang.
import type { Lang } from '@skmtc/core'
import invariant from 'tiny-invariant'
import { dirname } from '@std/path/posix/dirname'
import { CsFile } from '@/src/CsFile.ts'
import { CsDefinition } from '@/src/CsDefinition.ts'
import { CsImport } from '@/src/CsImport.ts'
import { CsIdentifier, isCsIdentifier } from '@/src/CsIdentifier.ts'
import { toCsEntityType } from '@/src/createIdentifier.ts'

/**
 * The C# {@link Lang}: the static `lang` of
 * {@link import('@/src/CsSnippet.ts').CsSnippet}, which every class built
 * on it inherits. The engine reads it from the projection class and
 * reaches C# only through these five functions.
 *
 * `noExport` is not read: visibility is a part of the head, which the
 * identifier renders (`exported: false` gives `internal`). A
 * `description` is the comment above the declaration. With none, the
 * comment comes from the value
 * ({@link import('@/src/CsDefinition.ts').CsDocumented}).
 */
export const csharp: Lang = {
  createFile: ({ path, settings }) => new CsFile({ path, settings }),

  toDefinition: ({ context, identifier, value, description }) => {
    invariant(
      isCsIdentifier(identifier),
      `CsDefinition needs a CsIdentifier to render '${identifier.name}', got a foreign identifier`
    )

    return new CsDefinition({ context, identifier, value, description })
  },

  // C# imports a namespace and never a name, so the identifier is not read.
  toImport: ({ module }) => new CsImport({ path: module }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new CsIdentifier({ name, typeName, exported, type: toCsEntityType(type) }),

  // A name is one type in a namespace, which is a folder.
  toNameScope: ({ path }) => dirname(path)
}
