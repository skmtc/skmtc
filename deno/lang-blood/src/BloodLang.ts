import type { Lang } from '@skmtc/core/Lang'
import invariant from 'tiny-invariant'
import { dirname } from '@std/path/posix/dirname'
import { BloodDefinition } from '@/src/BloodDefinition.ts'
import { BloodFile } from '@/src/BloodFile.ts'
import { BloodIdentifier, isBloodIdentifier } from '@/src/BloodIdentifier.ts'
import { BloodImport } from '@/src/BloodImport.ts'
import { toBloodEntityType } from '@/src/createIdentifier.ts'

/**
 * The Blood {@link Lang}: the static `lang` of
 * {@link import('@/src/BloodSnippet.ts').BloodSnippet}, which every class
 * built on it inherits. The engine reads it from the projection class and
 * reaches Blood only through these factories.
 */
export const blood: Lang = {
  createFile: ({ path, settings }) => new BloodFile({ path, settings }),

  toDefinition: ({ context, identifier, value, description }) => {
    invariant(
      isBloodIdentifier(identifier),
      `BloodDefinition needs a BloodIdentifier to render '${identifier.name}', got a foreign identifier`
    )

    return new BloodDefinition({
      context,
      identifier,
      value,
      description
    })
  },

  toImport: ({ module }) => new BloodImport(module),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new BloodIdentifier({ name, typeName, exported, type: toBloodEntityType(type) }),

  // A name is one definition in a namespace, which is a folder.
  toNameScope: ({ path }) => dirname(path)
}
