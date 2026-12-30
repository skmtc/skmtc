import type { Lang } from '@skmtc/core/Lang'
import { Present } from '@skmtc/core/Nothing'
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
 * `noExport`, `exported` and `description` are not read. Every generated
 * declaration is `public`, and the value of a definition renders its own
 * doc comment.
 */
export const java: Lang = {
  createFile: ({ path, settings }) => new JavaFile({ path, settings }),

  toDefinition: ({ context, identifier, value }) => {
    invariant(
      isJavaIdentifier(identifier),
      `JavaDefinition needs a JavaIdentifier to render '${identifier.name}', got a foreign identifier`
    )

    return new JavaDefinition({ context, identifier, value })
  },

  // Java imports one type: the name of the definition, in the package of its file.
  toImport: ({ identifier, module }) => new JavaImport({ name: identifier.name, path: new Present(module) }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new JavaIdentifier({ name, typeName, exported, type: toJavaEntityType(type) }),

  // A name is one type in a package, which is a folder.
  toNameScope: ({ path }) => dirname(path),

  // A public type is in the file of its name. Two types whose files differ
  // only in case thus cannot share one file: the engine gives the second a
  // counter, and a path that is built from `name` is the file of that name.
  oneDeclarationPerFile: true
}
