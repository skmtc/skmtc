import type { Lang } from '@skmtc/core/Lang'
import { dirname } from '@std/path/posix/dirname'
import { RsFile } from '@/src/RsFile.ts'
import { RsDefinition } from '@/src/RsDefinition.ts'
import { RsImport } from '@/src/RsImport.ts'
import { RsIdentifier, isRsIdentifier } from '@/src/RsIdentifier.ts'
import { toRsEntityType } from '@/src/createIdentifier.ts'

/**
 * The Rust {@link Lang}: the static `lang` of
 * {@link import('@/src/RsSnippet.ts').RsSnippet}, which every class built on it
 * inherits. The engine reads it from the projection class and reaches
 * Rust only through these factories.
 *
 * `noExport` is not read: `exported` on the identifier is Rust's `pub`. A
 * `description` is the doc comment above the declaration. With none, the
 * comment comes from the value
 * ({@link import('@skmtc/core/Documented').Documented}).
 */
export const rust: Lang = {
  createFile: ({ path }) => new RsFile({ path }),

  toDefinition: ({ context, identifier, value, description }) => {
    if (!isRsIdentifier(identifier)) {
      throw new Error(
        `RsDefinition needs a RsIdentifier to render '${identifier.name}', got a foreign identifier`
      )
    }

    return new RsDefinition({
      context,
      identifier,
      value,
      description
    })
  },

  // `use super::order::Order;`: the name, from the module that the file is.
  toImport: ({ identifier, module }) => new RsImport({ module, names: [identifier.name] }),

  toIdentifier: ({ name, type, typeName, exported }) =>
    new RsIdentifier({ name, typeName, exported, type: toRsEntityType(type) }),

  // The `mod.rs` of a folder makes the name of each model public from the
  // folder, so a name is one definition in a folder.
  toNameScope: ({ path }) => dirname(path)
}
