// What a stack server's reply says about a failed run.

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The message of the run's `RUN_FAILED` issue, when the manifest has one. */
export const toRunFailure = (data: unknown): string | undefined => {
  const manifest = isRecord(data) ? data.manifest : undefined
  const issues =
    isRecord(manifest) && Array.isArray(manifest.parseIssues) ? manifest.parseIssues : []
  const failure = issues.find(issue => isRecord(issue) && issue.type === 'RUN_FAILED')

  if (!isRecord(failure)) return undefined

  return typeof failure.message === 'string' ? failure.message : 'the run failed'
}
