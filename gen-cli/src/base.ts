import { withVariant } from '@skmtc/core'
import { sanitizeIdentifier, toTsOasOperationProjectionBase } from '@skmtc/lang-typescript'
import denoJson from '../deno.json' with { type: 'json' }
import { CliWords } from './CliWords.ts'
import { toCommandDefaults } from './CommandDefaults.ts'
import { CommandDocument } from './CommandDocument.ts'
import type { CommandPlace } from './CommandPlace.ts'
import type { CommandSettings } from './CommandSettings.ts'
import type { EnrichmentSchema } from './enrichments.ts'
import { CLI_ROOT } from './paths.ts'

/** What the entry gives each command it inserts. */
export type CommandOptions = {
  /** Where the command sits in the tree: its groups and its name. */
  place: CommandPlace
  /** How the command behaves: the settings of the operation, or of the alias (spec R3a) it is built for. */
  settings: CommandSettings
}

/**
 * The package's one projection base. A command's identifier and file come
 * from its full name: the names of its groups, then its own. Those come from
 * its settings or from method and path, never from `operationId`.
 */
export const CliCommandBase = toTsOasOperationProjectionBase<EnrichmentSchema, CommandOptions>({
  id: denoJson.name,

  // `databasesTablesListCommand`. An alias (spec R3a) has its own full name, so its own identifier and file.
  toIdentifierName({ variant, options: { place } }): string {
    const words = new CliWords({
      text: place.fullName.flatMap(name => name.words).join(' ')
    })

    return withVariant(sanitizeIdentifier(`${words.camel}Command`), variant)
  },

  toIdentifierType: () => ({ type: 'variable' }),

  // `@/cli/databases/tables/list.ts`: one folder for each group. The engine
  // adds the project's `settings.generatedSuffix`: `list.generated.ts`.
  toExportPath({ options: { place } }): string {
    return `${CLI_ROOT}/${place.fullName.map(name => name.kebab).join('/')}.ts`
  },

  // What the document says about the command, as an enrichment (spec §4.1).
  toEnrichmentDefaults({ operation }): EnrichmentSchema {
    const document = new CommandDocument({ operation, extensionFields: operation.extensionFields })
    const subject = toCommandDefaults({ operation, document })

    return { subject, generator: undefined, stack: undefined }
  }
})
