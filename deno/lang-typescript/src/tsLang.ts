import type { Lang } from '@skmtc/core'
import { toValueDescription } from '@skmtc/core/Documented'
import { nothing } from '@skmtc/core/Nothing'
import invariant from 'npm:tiny-invariant@1.3.3'
import { TsFile } from './TsFile.ts'
import { TsDefinition } from './TsDefinition.ts'
import { TsImport } from './TsImport.ts'
import { TsIdentifier } from './TsIdentifier.ts'
import { toTsEntityType } from './createIdentifier.ts'

/**
 * The TypeScript {@link Lang} — carried as the static `lang` on
 * {@link import('./TsSnippet.ts').TsSnippet} and inherited by every class
 * built on it. Its only consumers are the engine's Drivers, which read it
 * off the projection class (`projection.lang`) ephemerally at each use
 * site. The engine reaches TypeScript only through these neutral
 * factories; it never names `TsFile` / `TsDefinition` / `TsImport` itself.
 */
export const typescript: Lang = {
  createFile: ({ path, settings }) => new TsFile({ path, settings }),

  toDefinition: ({ context, identifier, value, noExport, description }) => {
    // The engine holds identifiers as the neutral `IdentifierBase`; this is the
    // one boundary that narrows back to the concrete `TsIdentifier` before
    // handing it on (a foreign identifier here is a misconfiguration).
    invariant(
      identifier instanceof TsIdentifier,
      `TsDefinition needs a TsIdentifier to render '${identifier.name}', got a foreign identifier`
    )

    return new TsDefinition({
      context,
      identifier,
      value,
      noExport,
      // A Driver passes no description, so the JSDoc is the one that the value carries.
      description: description.or(toValueDescription(value)),
      leadingComment: nothing
    })
  },

  // The Driver's cross-file import of a peer Definition's identifier.
  toImport: ({ identifier, module }) => {
    invariant(
      identifier instanceof TsIdentifier,
      `TsImport needs a TsIdentifier to import '${identifier.name}', got a foreign identifier`
    )

    return TsImport.fromIdentifier(module, identifier)
  },

  // The engine's identifier-assembly seam: `name` from `toIdentifierName`,
  // the rest spread from `toIdentifierType`. Narrows the opaque `type`
  // string to this language's typed `TsEntityType`.
  toIdentifier: ({ name, type, typeName, exported }) =>
    new TsIdentifier({ name, typeName, exported, type: toTsEntityType(type) }),

  // A name is one definition in a file (a module).
  toNameScope: ({ path }) => path
}
