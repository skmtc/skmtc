import type { ClientSettings } from '@skmtc/core/Settings'
import type { SerializableAttribution } from '@skmtc/core/worker/types'
import { toDocumentInput } from '@/lib/document-input.ts'
import type { FileType } from '@/lib/types.ts'
import type { GenerateResponse } from '@/types/generateResponse.ts'

// Re-export so existing callers (e.g. `services/generateSandboxApi.ts`)
// can continue importing `GenerateResponse` from this module without
// churn.
export type { GenerateResponse } from '@/types/generateResponse.ts'

export const description =
  'Web worker proof of concept - test generator execution in isolated worker'

type GenerateWithWorkerArgs = {
  schemaContents: string
  /**
   * File type of the schema source. Both `json` and `yaml` route through
   * the OpenAPI converter.
   */
  fileType: FileType
  clientSettings: ClientSettings | undefined
  bundlePath: string
  /**
   * Optional gen-maps (attribution) emission config. When a `postPass`
   * block is present, the worker emits sidecars + a generation map
   * alongside artifacts. Caller writes them to disk. (Capture is always
   * on in core; this only controls emission.)
   */
  attribution?: SerializableAttribution
}

export const generateWithWorker = ({
  schemaContents,
  fileType,
  clientSettings,
  bundlePath,
  attribution
}: GenerateWithWorkerArgs): Promise<GenerateResponse> => {
  const workerUrl = new URL(bundlePath, import.meta.url)

  const worker = new Worker(workerUrl.href, {
    type: 'module',
    deno: {
      permissions: {
        read: true,
        net: false,
        write: true,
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
              type: 'GENERATE',
              payload: {
                document,
                clientSettings,
                attribution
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
          const { artifacts, manifest, logs, sidecars, generationMap } = e.data
          resolve({ artifacts, manifest, logs, sidecars, generationMap })
          break
        }

        case 'ERROR': {
          console.error('❌ Worker error:', e.data.error)
          worker.terminate()

          // `error` is the message that the worker caught, as text.
          reject(new Error(String(e.data.error), { cause: e.data }))
          break
        }
      }
    }

    worker.onerror = error => {
      console.error('❌ Worker error:', error)

      // Without `preventDefault`, the error goes on to this process as an
      // unhandled error in a child worker, and ends it: a watch run too.
      error.preventDefault()
      worker.terminate()

      // An `Error` with the message of the event: a caller that prints
      // `error.message` then names the cause, and not `[object ErrorEvent]`.
      reject(new Error(error.message, { cause: error }))
    }
  })
}
