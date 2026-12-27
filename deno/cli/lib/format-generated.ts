import type { ClientSettings } from '@skmtc/core/Settings'
import type { FormatWarning } from '@skmtc/format/types'
import type { GenerateResponse } from '@/types/generateResponse.ts'

type FormatGeneratedArgs = {
  generated: GenerateResponse
  clientSettings: ClientSettings | undefined
}

/**
 * The result of a run with its files formatted, when `settings.format` asks for
 * it. A stack server with a formatter has already done that with the same
 * setting, so its files stay as they are. What was not formatted is written as
 * the generators wrote it, with a warning on stderr.
 *
 * The formatters are imported here, not at the top of the module, so that a
 * project that does not format never loads one.
 */
export const formatGenerated = async (
  { generated, clientSettings }: FormatGeneratedArgs
): Promise<GenerateResponse> => {
  if (generated.formatWarnings) {
    report(generated.formatWarnings)
    return generated
  }
  if (!clientSettings?.format?.length) return generated

  const { formatRun } = await import('@skmtc/format/formatRun')
  const { localFormatter } = await import('@skmtc/format/localFormatter')
  const { go } = await import('@skmtc/format/go')
  const { python } = await import('@skmtc/format/python')
  const { typescript } = await import('@skmtc/format/typescript')

  const formatter = localFormatter([typescript(), go(), python()])
  const { warnings, ...formatted } = await formatRun({
    formatter,
    run: generated,
    config: clientSettings.format
  })
  report(warnings)

  return { ...generated, ...formatted }
}

const report = (warnings: FormatWarning[]): void => {
  for (const { path, message } of warnings) {
    console.error(`Warning: not formatted${path === undefined ? '' : `: ${path}`}: ${message}`)
  }
}
