import { type ClientSettings, StackTrail, toArtifacts } from '@skmtc/core'
import type { OpenAPIV3 } from 'openapi-types'
import typescriptEntry from '@skmtc/gen-typescript'
import zodEntry from '@skmtc/gen-zod'
import sdkEntry from '../mod.ts'

export const id = '@skmtc/gen-sdk'

type ToArtifactsArgs = Parameters<typeof toArtifacts>[0]

/**
 * The peers that this generator inserts from. Their entries are in the stack, where core reads
 * their enrichment schemas, and `skip` names them, so a run writes only the models that a function
 * inserts.
 */
const peers = { [zodEntry.id]: zodEntry, [typescriptEntry.id]: typescriptEntry }

/** Arguments for {@link run}. */
type RunArgs = {
  document: OpenAPIV3.Document
  /** This generator's `skmtc.config.json` enrichments, as under `settings.enrichments[id]`. */
  enrichments?: Record<string, unknown>
}

/** One run of this generator over `document`, with `basePath: './src'`, as the CLI host runs it. */
export const run = ({ document, enrichments }: RunArgs): ReturnType<typeof toArtifacts> => {
  const settings: ClientSettings = {
    basePath: './src',
    skip: Object.keys(peers),
    ...(enrichments === undefined ? {} : { enrichments: { [id]: enrichments } }),
  }

  return toArtifacts({
    traceId: 'gen-sdk-test',
    spanId: 'fixture',
    startAt: Date.now(),
    document: { type: 'oas', value: document },
    settings,
    stackTrail: new StackTrail([]),
    silent: true,
    // @ts-expect-error - the map is generic over the enrichment type; one entry is not
    toGeneratorConfigMap: (): ReturnType<ToArtifactsArgs['toGeneratorConfigMap']> => ({ [id]: sdkEntry, ...peers }),
  })
}
