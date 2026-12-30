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

    return new ErlangDefinition({
      context,
      identifier,
      value,
      description,
    })
  },

  // Erlang reads a name of another module through the module, so the identifier is not read.
  toImport: ({ module }) => new ErlangImport({ module }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new ErlangIdentifier({ name, typeName, exported, type: toErlangEntityType(type) }),

  // A model is a module, and the name of a module is one name in the whole system.
  //
  // `oneDeclarationPerFile` is not set. It is a fact of the whole language for
  // the engine, and an Erlang file also holds the functions of an operation
  // module: with it, the second function of a file gets a counter. A model
  // whose name is from `ErlangName.toAtom()` needs no more than the scope
  // above: such a name is in lower case, so two files never differ only in
  // case. Two modules of one name get a counter, and a path that is built
  // from `name` is the file of that name. A generator that makes a module
  // name with capitals in it does not have this: two names that differ only
  // in case get no counter and one file.
  toNameScope: () => MODULE_SCOPE,
}
