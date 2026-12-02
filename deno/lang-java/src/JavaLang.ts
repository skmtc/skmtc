import type { Lang } from '@skmtc/core'
import invariant from 'tiny-invariant'
import { dirname } from '@std/path/posix/dirname'
import { JavaFile } from '@/src/JavaFile.ts'
import { JavaDefinition } from '@/src/JavaDefinition.ts'
import { JavaImport } from '@/src/JavaImport.ts'
import { JavaIdentifier, isJavaIdentifier } from '@/src/JavaIdentifier.ts'
import { toJavaEntityType } from '@/src/createIdentifier.ts'

/**
 * The Java {@link Lang}: the static `lang` of
 * {@link import('@/src/JavaSnippet.ts').JavaSnippet}, which every class
 * built on it inherits. The engine reads it from the projection class and
 * reaches Java only through these factories.
 *
 * `noExport` is not read: the identifier says whether its type is
 * `public` (`exported`). A `description` is the doc comment above the
 * declaration. With none, the comment comes from the value
 * ({@link import('@/src/JavaDefinition.ts').JavaDocumented}).
 */
export const java: Lang = {
  createFile: ({ path, settings }) => new JavaFile({ path, settings }),

  toDefinition: ({ context, identifier, value, description }) => {
    invariant(
      isJavaIdentifier(identifier),
      `JavaDefinition needs a JavaIdentifier to render '${identifier.name}', got a foreign identifier`
    )

    return new JavaDefinition({ context, identifier, value, description })
  },

  // Java imports one type: the name of the definition, in the package of its file.
  toImport: ({ identifier, module }) => new JavaImport({ name: identifier.name, path: module }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new JavaIdentifier({ name, typeName, exported, type: toJavaEntityType(type) }),

  // A name is one type in a package, which is a folder.
  toNameScope: ({ path }) => dirname(path)
}
