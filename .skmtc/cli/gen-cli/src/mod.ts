import { type Method, type OasOperationEntry, toOasOperationEntry } from '@skmtc/core'
import denoJson from '../deno.json' with { type: 'json' }
import { CliCommandBase } from './base.ts'
import { CliCommand } from './CliCommand.ts'
import { CommandDocument } from './CommandDocument.ts'
import { CommandPlace } from './CommandPlace.ts'
import { CommandSettings, type CommandSources } from './CommandSettings.ts'
import { CliBodyMediaTypes } from './CliRequestBody.ts'
import { type EnrichmentSchema, toEnrichmentSchema } from './enrichments.ts'

/** The methods a command can be named for (spec §5.2). */
const commandMethods: readonly Method[] = ['get', 'post', 'put', 'patch', 'delete', 'head']

/**
 * One command for each operation, or one for each of its aliases (spec
 * R3a). The command adds itself to its group, and each new group adds itself
 * to its parent, so the entry does nothing else.
 */
export const commanderEntry: OasOperationEntry<EnrichmentSchema> =
  toOasOperationEntry<EnrichmentSchema>({
    id: denoJson.name,
    toEnrichmentSchema,
    // Structure only: the operations a command can be built for. Which of them
    // to generate is the consumer's choice, in `skmtc.config.json` `include` or `skip`.
    isSupported({ operation }) {
      // Spec R19: an operation whose body has no media type the CLI can build has no command.
      return (
        commandMethods.includes(operation.method) &&
        new CliBodyMediaTypes({ operation }).supported
      )
    },
    toEnrichmentDefaults: CliCommandBase.toEnrichmentDefaults,
    transform({ context, operation, variant }) {
      const enrichment = commanderEntry.toEnrichments({ operation, context, variant }).subject
      const document = new CommandDocument({ operation, extensionFields: operation.extensionFields })
      // As Forge: each alias is a command in place of the operation's own (spec R3a).
      // The aliases are the enrichment's, else the document's.
      const commands: CommandSources[] =
        enrichment?.aliases?.map(alias => ({ enrichment: alias })) ??
        document.aliases?.map(alias => ({ document: alias })) ?? [{ enrichment, document }]

      commands.forEach(sources => {
        const options = {
          place: new CommandPlace({ operation, ...sources }),
          settings: new CommandSettings(sources)
        }

        context.insertOperation({
          projection: CliCommand,
          operation,
          variant,
          options
        })
      })
    }
  })
