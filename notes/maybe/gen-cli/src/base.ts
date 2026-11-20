import { withVariant } from '@skmtc/core'
import { toTsOasOperationProjectionBase } from '@skmtc/lang-typescript'
import denoJson from '../deno.json' with { type: 'json' }
import { CommandDefaults } from './CommandDefaults.ts'
import { CommandPath } from './CommandPath.ts'
import { type CommandOptions, type EnrichmentSchema, toEnrichmentSchema } from './enrichments.ts'

/**
 * The package's one projection base. A command's identifier and file come
 * from its settings or from method and path, through `CommandPath`, never
 * from `operationId`.
 */
export const CliCommandBase = toTsOasOperationProjectionBase<EnrichmentSchema, CommandOptions>({
  id: denoJson.name,

  // An alias (spec R3a) has its own name and file, so the options fold into both.
  toIdentifierName({ operation, enrichments, variant, options }): string {
    return withVariant(new CommandPath({ operation, enrichments, alias: options?.alias }).identifier, variant)
  },

  toIdentifierType: () => ({ type: 'variable' }),

  toExportPath({ operation, enrichments, options }): string {
    return new CommandPath({ operation, enrichments, alias: options?.alias }).file
  },

  // The seed: the settings the document gives, `x-fern-*` keys included (spec §4.1).
  toEnrichmentDefaults({ operation }): EnrichmentSchema {
    return { subject: new CommandDefaults({ operation }).subject, generator: undefined, stack: undefined }
  },

  toEnrichmentSchema,
})
