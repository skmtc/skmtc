import type { Lang } from '@skmtc/core/Lang'
import invariant from 'tiny-invariant'
import { nothing, Present } from '@skmtc/core/Nothing'
import { dirname } from '@std/path/posix/dirname'
import { PhpFile } from '@/src/PhpFile.ts'
import { PhpDefinition } from '@/src/PhpDefinition.ts'
import { PhpImport } from '@/src/PhpImport.ts'
import { isPhpIdentifier, PhpIdentifier } from '@/src/PhpIdentifier.ts'
import { toPhpEntityType } from '@/src/createIdentifier.ts'

/**
 * The PHP {@link Lang}: the static `lang` of
 * {@link import('@/src/PhpSnippet.ts').PhpSnippet}, which every class built
 * on it inherits. The engine reads it from the projection class and
 * reaches PHP only through these factories.
 *
 * `noExport` has no PHP form: no class is private to its file. A
 * `description` is the doc comment above the declaration. With none, the
 * comment comes from the value
 * ({@link import('@skmtc/core/Documented').Documented}).
 */
export const php: Lang = {
  createFile: ({ path, settings }) => new PhpFile({ path, settings }),

  toDefinition: ({ context, identifier, value, description }) => {
    invariant(
      isPhpIdentifier(identifier),
      `PhpDefinition needs a PhpIdentifier to render '${identifier.name}', got a foreign identifier`,
    )

    return new PhpDefinition({
      context,
      identifier,
      value,
      description,
    })
  },

  // A class of the project: its short name, and the file that gives its namespace.
  toImport: ({ identifier, module }) =>
    new PhpImport({ name: identifier.name, path: new Present(module), alias: nothing }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new PhpIdentifier({ name, typeName, exported, type: toPhpEntityType(type) }),

  // A name is one class in a namespace, which PSR-4 makes a folder.
  toNameScope: ({ path }) => dirname(path),
}
