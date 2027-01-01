import { toMediaTypeEssence } from '@/oas/mediaType/jsonMediaType.ts'

/** Media types of text that are not `text/*` and have no `+json` or `+xml` suffix. */
const TEXT_MEDIA_TYPES = [
  'application/json',
  'application/x-ndjson',
  'application/jsonl',
  'application/x-www-form-urlencoded',
  'application/xml'
]

/**
 * True when a value in a body of this media type can only be text: JSON
 * (`application/json`, any `+json`, `application/x-ndjson`,
 * `application/jsonl`, `text/json`), `application/x-www-form-urlencoded`, XML
 * (`application/xml`, `text/xml`, any `+xml`) and `text/*`. Parameters and
 * case are ignored.
 *
 * False for every other media type. A body of one can carry bytes:
 * `multipart/*`, `application/octet-stream`, `image/*`, `application/pdf`,
 * and the range `*\/*`, which does not say what the body is.
 */
export const isTextMediaType = (mediaType: string): boolean => {
  const essence = toMediaTypeEssence(mediaType)

  return (
    TEXT_MEDIA_TYPES.includes(essence) ||
    essence.startsWith('text/') ||
    essence.endsWith('+json') ||
    essence.endsWith('+xml')
  )
}
