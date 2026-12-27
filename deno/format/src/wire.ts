import * as v from 'valibot'
import type { FilesByPath, FormattedFiles } from '@/src/types.ts'

/** The body of a request to a format server. */
export type FormatRequest = { files: FilesByPath }

const filesByPath: v.GenericSchema<FilesByPath> = v.record(v.string(), v.string())

export const formatRequest: v.GenericSchema<FormatRequest> = v.object({ files: filesByPath })

export const formattedFiles: v.GenericSchema<FormattedFiles> = v.object({
  files: filesByPath,
  warnings: v.array(v.object({ path: v.optional(v.string()), message: v.string() }))
})
