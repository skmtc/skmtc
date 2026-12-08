import { type ClientSettings, StackTrail, toArtifacts, toEnrichmentDefaults } from '@skmtc/core'
import type { OpenAPIV3 } from 'openapi-types'
import sdkEntry from '@skmtc/gen-sdk'
import typescriptEntry from '@skmtc/gen-typescript'
import zodEntry from '@skmtc/gen-zod'
import commanderEntry from '../mod.ts'

export const id = '@skmtc/gen-cli'

/** The generator of the SDK that each command calls. Its settings name the credentials. */
export const sdkId = '@skmtc/gen-sdk'

type ToArtifactsArgs = Parameters<typeof toArtifacts>[0]

/**
 * The peers that this generator inserts from. Their entries are in the stack, where core reads
 * their enrichment schemas, and `skip` names them, so a run writes only the request functions and
 * the models that a command inserts.
 */
const peers = { [sdkEntry.id]: sdkEntry, [zodEntry.id]: zodEntry, [typescriptEntry.id]: typescriptEntry }

/** `settings`, with the peers added to its `skip`. */
const withPeersSkipped = (settings: ClientSettings): ClientSettings => ({
  ...settings,
  skip: [...(settings.skip ?? []), ...Object.keys(peers)],
})

/** Arguments for {@link run}. */
type RunArgs = {
  document: OpenAPIV3.Document
  /** This generator's `skmtc.config.json` enrichments, as under `settings.enrichments[id]`. */
  enrichments?: Record<string, unknown>
  /** The SDK generator's enrichments, as under `settings.enrichments['@skmtc/gen-sdk']`. */
  sdk?: Record<string, unknown>
  /** Whole `skmtc.config.json` settings, for `include` or `skip`. They replace `enrichments`. */
  settings?: ClientSettings
}

/** One run of this generator over `document`, with `basePath: './src'`, as the CLI host runs it. */
export const run = ({ document, enrichments, sdk, settings }: RunArgs): ReturnType<typeof toArtifacts> =>
  toArtifacts({
    traceId: 'gen-cli-test',
    spanId: 'fixture',
    startAt: Date.now(),
    document: { type: 'oas', value: document },
    settings: withPeersSkipped(
      settings ??
        {
          basePath: './src',
          enrichments: {
            ...(enrichments === undefined ? {} : { [id]: enrichments }),
            ...(sdk === undefined ? {} : { [sdkId]: sdk }),
          },
        },
    ),
    stackTrail: new StackTrail([]),
    silent: true,
    // @ts-expect-error - the map is generic over the enrichment type; one entry is not
    toGeneratorConfigMap: (): ReturnType<ToArtifactsArgs['toGeneratorConfigMap']> => ({ [id]: commanderEntry, ...peers }),
  })

type EnrichmentDefaultsArgs = Parameters<typeof toEnrichmentDefaults>[0]

/** Arguments for {@link defaults}. */
type DefaultsArgs = {
  document: OpenAPIV3.Document
  /**
   * `skmtc.config.json` settings, as `skmtc describe` reads them. Their `parse`
   * decides which operations parse, so the enrichment defaults must use the run's.
   */
  settings?: ClientSettings
}

/**
 * This generator's enrichment defaults for `document`, as `skmtc describe` reports
 * them: `path → method → 'main' → subject enrichment` (spec §4.1).
 */
export const defaults = (
  { document, settings }: DefaultsArgs,
): ReturnType<typeof toEnrichmentDefaults>['enrichmentDefaults'][string] =>
  toEnrichmentDefaults({
    traceId: 'gen-cli-test',
    spanId: 'defaults',
    document: { type: 'oas', value: document },
    settings,
    stackTrail: new StackTrail([]),
    silent: true,
    // @ts-expect-error - the map is generic over the enrichment type; one entry is not
    toGeneratorConfigMap: (): ReturnType<EnrichmentDefaultsArgs['toGeneratorConfigMap']> => ({ [id]: commanderEntry }),
  }).enrichmentDefaults[id]
