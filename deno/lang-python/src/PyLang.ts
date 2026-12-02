import type { Lang } from '@skmtc/core'
import invariant from 'npm:tiny-invariant@1.3.3'
import { PyFile } from '@/src/PyFile.ts'
import { PyDefinition } from '@/src/PyDefinition.ts'
import { PyImport } from '@/src/PyImport.ts'
import { PyIdentifier, isPyIdentifier } from '@/src/PyIdentifier.ts'
import { toPyEntityType } from '@/src/createIdentifier.ts'

/**
 * The Python {@link Lang}: the static `lang` of
 * {@link import('@/src/PySnippet.ts').PySnippet}, which every class built on it
 * inherits. The engine reads it from the projection class and reaches
 * Python only through these four factories.
 *
 * `noExport` and `description` have no Python form at this level. A private
 * name starts with an underscore, which is the generator's naming rule. A
 * docstring is a part of the value.
 */
export const python: Lang = {
  createFile: ({ path, settings }) => new PyFile({ path, settings }),

  toDefinition: ({ context, identifier, value }) => {
    invariant(
      isPyIdentifier(identifier),
      `PyDefinition needs a PyIdentifier to render '${identifier.name}', got a foreign identifier`
    )

    return new PyDefinition({ context, identifier, value })
  },

  toImport: ({ identifier, module }) => PyImport.fromIdentifier(module, identifier),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new PyIdentifier({ name, typeName, exported, type: toPyEntityType(type) }),

  // A name is one definition in a file (a module).
  toNameScope: ({ path }) => path
}
