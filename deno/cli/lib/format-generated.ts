import type { RunFiles } from '@skmtc/format/formatRun'

/**
 * Formats the files of a run in this process, for `settings.format`. What
 * cannot be formatted is written as the generators wrote it, with a warning on
 * stderr.
 *
 * The formatters are imported here, not at the top of the module, so that a
 * project that does not format never loads one.
 */
export const formatGenerated = async (run: RunFiles): Promise<RunFiles> => {
  const { formatRun } = await import('@skmtc/format/formatRun')
  const { localFormatter } = await import('@skmtc/format/localFormatter')
  const { go } = await import('@skmtc/format/go')
  const { python } = await import('@skmtc/format/python')
  const { typescript } = await import('@skmtc/format/typescript')

  const formatter = localFormatter([typescript(), go(), python()])
  const { warnings, ...formatted } = await formatRun({ formatter, run })

  for (const { path, message } of warnings) {
    console.error(`Warning: not formatted${path === undefined ? '' : `: ${path}`}: ${message}`)
  }

  return formatted
}
