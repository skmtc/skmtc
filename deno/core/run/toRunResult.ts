import type { ToArtifactsResult } from '@/context/generateTypes.ts'
import type { toArtifacts, TransformArgs } from '@/run/toArtifacts.ts'

type ToRunResultArgs = Pick<TransformArgs, 'traceId' | 'spanId' | 'startAt'> & {
  /** What the run of the `CoreContext` gave. */
  result: ToArtifactsResult
}

/** The result of a run for its host: the manifest is made here, when the run ends. */
export const toRunResult = ({
  result,
  traceId,
  spanId,
  startAt
}: ToRunResultArgs): ReturnType<typeof toArtifacts> => {
  const { artifacts, logs, sidecars, generationMap, inspection } = result
  const { files, previews, results, parseIssues, enrichmentWarnings } = result

  return {
    artifacts,
    manifest: {
      files,
      previews,
      traceId,
      spanId,
      results,
      parseIssues,
      enrichmentWarnings,
      deploymentId: Date.now().toString(),
      region: undefined,
      startAt,
      endAt: Date.now()
    },
    logs,
    sidecars,
    generationMap,
    inspection
  }
}
