import type { Lang } from '@skmtc/core/Lang'
import invariant from 'tiny-invariant'
import { Present } from '@skmtc/core/Nothing'
import { dirname } from '@std/path/posix/dirname'
import { RubyFile } from '@/src/RubyFile.ts'
import { RubyDefinition } from '@/src/RubyDefinition.ts'
import { RubyImport } from '@/src/RubyImport.ts'
import { RubyIdentifier, isRubyIdentifier } from '@/src/RubyIdentifier.ts'
import { toRubyEntityType } from '@/src/createIdentifier.ts'

/**
 * The Ruby {@link Lang}: the static `lang` of
 * {@link import('@/src/RubySnippet.ts').RubySnippet}, which every class
 * built on it inherits. The engine reads it from the projection class
 * and reaches Ruby only through these factories.
 *
 * `noExport` has no Ruby form: every constant of a module can be read
 * from outside it. A `description` is the comment above the declaration.
 * With none, the comment comes from the value
 * ({@link import('@skmtc/core/Documented').Documented}).
 */
export const ruby: Lang = {
  createFile: ({ path, settings }) => new RubyFile({ path, settings }),

  toDefinition: ({ context, identifier, value, description }) => {
    invariant(
      isRubyIdentifier(identifier),
      `RubyDefinition needs a RubyIdentifier to render '${identifier.name}', got a foreign identifier`
    )

    return new RubyDefinition({
      context,
      identifier,
      value,
      description
    })
  },

  // A definition in another file is a constant, which the file loads on its first read.
  toImport: ({ identifier, module }) => new RubyImport({
    path: module,
    name: new Present(identifier.name)
  }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new RubyIdentifier({ name, typeName, exported, type: toRubyEntityType(type) }),

  // A constant is one definition in a module, which is a folder.
  toNameScope: ({ path }) => dirname(path)
}
