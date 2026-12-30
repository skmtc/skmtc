import type { ClientSettings } from '@skmtc/core/Settings'
import type { EnrichmentDefaults } from '@skmtc/core/EnrichmentDefaults'
import type { EnrichmentDescriptor } from '@skmtc/core/EnrichmentDescriptor'
import type { EnrichmentJsonSchemas } from '@skmtc/core/EnrichmentJsonSchemas'
import type { ParseIssue } from '@skmtc/core/ParseIssue'
import type { DocumentSubjects, SupportedSubjects } from '@skmtc/core/SupportedSubjects'
import { toDocumentInput } from '@/lib/document-input.ts'
import { toEngineSettings } from '@/lib/project-config.ts'
import type { FileType } from '@/lib/types.ts'

/**
 * Host-side result of a `DESCRIBE` worker run — the read-only metadata
 * the preview rail needs, in the same shapes the hub runner returns
 * from `/subjects`, `/descriptors`, `/enrichment-defaults`.
 */
export type DescribeResponse = {
  subjects: SupportedSubjects
  /**
   * Every operation, webhook and model of the document. Absent when the
   * document could not be parsed, or the bundle has a core before 0.85.1.
   */
  documentSubjects?: DocumentSubjects
  descriptors: EnrichmentDescriptor[]
  /**
   * The enrichments of each generator as JSON Schemas, for the schema of the
   * project's config (see `config-schema.ts`). Absent when the project's
   * bundle has a core before 0.85.1.
   */
  enrichmentSchemas?: EnrichmentJsonSchemas[]
  enrichmentDefaults: EnrichmentDefaults
  parseIssues: ParseIssue[]
}

type DescribeWithWorkerArgs = {
  schemaContents: string
  /** File type of the schema source: how the OpenAPI text is parsed. */
  fileType: FileType
  clientSettings: ClientSettings | undefined
  bundlePath: string
}

/**
 * Spawn the project's bundle worker and run a single `DESCRIBE` message.
 *
 * Mirrors {@link generateWithWorker} but for the read-only metadata
 * pass: no artifacts are produced and nothing is written to disk, so the
 * worker is spawned without `write` permission. On `READY` we post the
 * host-built `document` + `clientSettings`; the worker replies with one
 * `RESULT` carrying subjects + descriptors + defaults.
 */
export const describeWithWorker = ({
  schemaContents,
  fileType,
  clientSettings,
  bundlePath
}: DescribeWithWorkerArgs): Promise<DescribeResponse> => {
  const workerUrl = new URL(bundlePath, import.meta.url)

  const worker = new Worker(workerUrl.href, {
    type: 'module',
    deno: {
      permissions: {
        read: true,
        net: false,
        write: false,
        env: true,
        run: false
      }
    }
  })

  return new Promise((resolve, reject) => {
    worker.onmessage = async (e: MessageEvent) => {
      const { type } = e.data

      switch (type) {
        case 'READY': {
          // An error here is in a message handler, so nothing catches it:
          // without the catch it ends the process.
          try {
            const document = await toDocumentInput(schemaContents, fileType)
            worker.postMessage({
              type: 'DESCRIBE',
              payload: {
                document,
                clientSettings: toEngineSettings(clientSettings)
              }
            })
          } catch (error) {
            worker.terminate()
            reject(error)
          }
          break
        }

        case 'RESULT': {
          worker.terminate()
          const {
            subjects,
            documentSubjects,
            descriptors,
            enrichmentSchemas,
            enrichmentDefaults,
            parseIssues
          } = e.data
          resolve({
            subjects,
            documentSubjects,
            descriptors,
            enrichmentSchemas,
            enrichmentDefaults,
            parseIssues
          })
          break
        }

        case 'ERROR': {
          worker.terminate()
          reject(new Error(e.data.error ?? String(e.data)))
          break
        }
      }
    }

    worker.onerror = error => {
      // Without `preventDefault`, the error goes on to this process as an
      // unhandled error in a child worker, and ends it (see `generate-worker.ts`).
      error.preventDefault()
      worker.terminate()
      reject(new Error(error.message || 'The worker failed to start'))
    }
  })
}
