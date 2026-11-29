import type { OpenAPIV3 } from 'openapi-types'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { toJsonPointer } from '@/types/JsonPointer.ts'

/** Called with each entry core reads from the document, and its pointer. */
type Take = (pointer: string, value: unknown) => void

/** `container`, read through: each entry read from it is passed to `take` first. */
const toTakingEntries = <T extends object>(container: T, segments: string[], take: Take): T =>
  new Proxy(container, {
    get: (target, key) => {
      const value: unknown = Reflect.get(target, key)

      if (typeof key === 'string' && Object.hasOwn(target, key)) {
        take(toJsonPointer([...segments, key]), value)
      }

      return value
    }
  })

/**
 * The document the parse reads: `document`, with each entry of `paths`,
 * `webhooks` and each `components` bucket passed to `take` when core reads
 * it. A host may give a new copy of an entry on each read, so what core
 * learns about an entry by identity it learns on each read.
 *
 * It writes nothing to `document`. The document and its `components` are
 * copied one level deep; the entries are read through, not copied.
 */
export const toTakingDocument = (document: OpenAPIV3.Document, take: Take): OpenAPIV3.Document => {
  const { paths, components } = document
  const webhooks: unknown = 'webhooks' in document ? document.webhooks : undefined

  return {
    ...document,
    ...(isPlainObject(paths) ? { paths: toTakingEntries(paths, ['paths'], take) } : {}),
    ...(isPlainObject(webhooks) ? { webhooks: toTakingEntries(webhooks, ['webhooks'], take) } : {}),
    ...(isPlainObject(components)
      ? {
          components: Object.fromEntries(
            Object.entries(components).map(([bucket, entries]) => [
              bucket,
              isPlainObject(entries) ? toTakingEntries(entries, ['components', bucket], take) : entries
            ])
          )
        }
      : {})
  }
}
