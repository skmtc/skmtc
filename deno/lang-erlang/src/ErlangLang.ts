import type { Lang } from '@skmtc/core/Lang'
import { ErlangFile } from '@/src/ErlangFile.ts'
import { ErlangDefinition } from '@/src/ErlangDefinition.ts'
import { ErlangImport } from '@/src/ErlangImport.ts'
import { ErlangIdentifier, isErlangIdentifier } from '@/src/ErlangIdentifier.ts'
import { toErlangEntityType } from '@/src/createIdentifier.ts'

/**
 * The scope of every model name. The name of a module is one name in the
 * whole Erlang system: modules have no package and no folder, and two
 * files named `pet.erl` in two folders are one module to the code loader.
 */
export const MODULE_SCOPE = 'the modules of the Erlang system'

/**
 * The Erlang {@link Lang}: the static `lang` of
 * {@link import('@/src/ErlangSnippet.ts').ErlangSnippet}, which every class
 * built on it inherits. The engine reads it from the projection class and
 * reaches Erlang only through these factories.
 *
 * `noExport` has no form here: the `exported` field of an identifier says
 * whether the file lists it in an export attribute. A `description` is the
 * `-doc` attribute above the declaration.
 */
export const erlang: Lang = {
  createFile: ({ path, settings }) => new ErlangFile({ path, settings }),

  toDefinition: ({ context, identifier, value, description }) => {
    if (!isErlangIdentifier(identifier)) {
      throw new Error(
        `ErlangDefinition needs an ErlangIdentifier to render '${identifier.name}', got a foreign identifier`,
      )
    }

    return new ErlangDefinition({ context, identifier, value, description })
  },

  // Erlang reads a name of another module through the module, so the identifier is not read.
  toImport: ({ module }) => new ErlangImport({ module }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new ErlangIdentifier({ name, typeName, exported, type: toErlangEntityType(type) }),

  // A model is a module, and the name of a module is one name in the whole system.
  toNameScope: () => MODULE_SCOPE,
}
