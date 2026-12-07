import { type ClientSettings, StackTrail, toArtifacts, toEnrichmentDefaults } from '@skmtc/core'
import type { OpenAPIV3 } from 'openapi-types'
import commanderEntry from '../mod.ts'

export const id = '@skmtc/gen-cli'

type ToArtifactsArgs = Parameters<typeof toArtifacts>[0]

/** Arguments for {@link run}. */
type RunArgs = {
  document: OpenAPIV3.Document
  /** This generator's `skmtc.config.json` enrichments, as under `settings.enrichments[id]`. */
  enrichments?: Record<string, unknown>
  /** Whole `skmtc.config.json` settings, for `include` or `skip`. They replace `enrichments`. */
  settings?: ClientSettings
}

/** One run of this generator over `document`, with `basePath: './src'`, as the CLI host runs it. */
export const run = ({ document, enrichments, settings }: RunArgs): ReturnType<typeof toArtifacts> =>
  toArtifacts({
    traceId: 'gen-cli-test',
    spanId: 'fixture',
    startAt: Date.now(),
    document: { type: 'oas', value: document },
    settings: settings ??
      { basePath: './src', ...(enrichments === undefined ? {} : { enrichments: { [id]: enrichments } }) },
    stackTrail: new StackTrail([]),
    silent: true,
    // @ts-expect-error - the map is generic over the enrichment type; one entry is not
    toGeneratorConfigMap: (): ReturnType<ToArtifactsArgs['toGeneratorConfigMap']> => ({ [id]: commanderEntry }),
  })

type EnrichmentDefaultsArgs = Parameters<typeof toEnrichmentDefaults>[0]

/** Arguments for {@link defaults}. */
type DefaultsArgs = {
  document: OpenAPIV3.Document
  /**
   * `skmtc.config.json` settings, as `skmtc describe` reads them. Their `parse`
   * decides which operations parse, so the seed must use the run's.
   */
  settings?: ClientSettings
}

/**
 * This generator's enrichment seed for `document`, as `skmtc describe` reports
 * it: `path → method → 'main' → subject enrichment` (spec §4.1).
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
