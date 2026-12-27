import * as v from 'valibot'
import type { FilesByPath, FormatWarning, Formatter } from '@/src/types.ts'
import { formattedFiles } from '@/src/wire.ts'

/** The most text in one request, in characters. A larger file has a request of its own. */
const MAX_REQUEST_CHARACTERS = 4 * 1024 * 1024

export type RemoteFormatterArgs = {
  /** The URL that a `toFormatHandler` server answers. */
  url: string
  /** Sent with each request, such as `authorization`. */
  headers?: Record<string, string>
  /** Replaces the global `fetch`. For a Worker's service binding:
   *  `request => env.FORMATTER.fetch(request)`. */
  fetch?: (request: Request) => Promise<Response>
}

/**
 * Formats on another server, so this one never loads a formatter. The files go
 * in requests of a limited size, one at a time. When a request fails, its files
 * stay unformatted, with one warning.
 */
export const remoteFormatter = (args: RemoteFormatterArgs): Formatter => {
  // Takes `args` whole: JSR gives a destructured argument the type `never` in its npm types.
  const { url, headers, fetch: send = request => fetch(request) } = args

  return async ({ files, config }) => {
    const changed: FilesByPath = {}
    const warnings: FormatWarning[] = []

    for (const batch of toBatches(files)) {
      try {
        const request = new Request(url, {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({ files: batch, config })
        })
        const response = await send(request)
        if (!response.ok) {
          await response.body?.cancel()
          throw new Error(`the format server answered ${response.status}`)
        }
        const body: unknown = await response.json()
        const result = v.parse(formattedFiles, body)
        Object.assign(changed, result.files)
        warnings.push(...result.warnings)
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        const count = Object.keys(batch).length
        warnings.push({ message: `Could not format ${count} file(s): ${reason}` })
      }
    }

    return { files: changed, warnings: toDistinct(warnings) }
  }
}

const toBatches = (files: FilesByPath): FilesByPath[] => {
  const batches: FilesByPath[] = []
  let size = Infinity

  for (const [path, content] of Object.entries(files)) {
    if (size + content.length > MAX_REQUEST_CHARACTERS) {
      batches.push({})
      size = 0
    }
    batches[batches.length - 1][path] = content
    size += content.length
  }

  return batches
}

/** Each batch can have the same warning about the config. */
const toDistinct = (warnings: FormatWarning[]): FormatWarning[] => [
  ...new Map(warnings.map(warning => [JSON.stringify(warning), warning])).values()
]
