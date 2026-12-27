import { formatterConfigs } from '@skmtc/core/FormatterConfig'
import * as v from 'valibot'
import type { FilesByPath, FormatRequest, FormattedFiles } from '@/src/types.ts'

const filesByPath: v.GenericSchema<FilesByPath> = v.record(v.string(), v.string())

/** The body of a request to a format server. */
export const formatRequest: v.GenericSchema<FormatRequest> = v.object({
  files: filesByPath,
  config: v.optional(formatterConfigs)
})

export const formattedFiles: v.GenericSchema<FormattedFiles> = v.object({
  files: filesByPath,
  warnings: v.array(v.object({ path: v.optional(v.string()), message: v.string() }))
})
