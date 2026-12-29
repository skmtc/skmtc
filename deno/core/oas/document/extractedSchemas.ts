import type { OasDocument } from '@/oas/document/Document.ts'
import type { ExtractedOrigin, RefOrigin, RefPlace, RefParts } from '@/helpers/refFns.ts'

/** For each document, the origin of each component schema that the parser made, by its key. */
const extractedOrigins = new WeakMap<OasDocument, Map<string, ExtractedOrigin>>()

/** @internal Records the component schemas of `document` that the parser made, each with its origin. */
export const recordExtractedSchemas = (document: OasDocument, origins: Record<string, ExtractedOrigin>): void => {
  const known = extractedOrigins.get(document) ?? new Map<string, ExtractedOrigin>()

  Object.entries(origins).forEach(([key, origin]) => known.set(key, origin))
  extractedOrigins.set(document, known)
}

/** @internal Forgets a component schema that the parser removed. */
export const forgetExtractedSchema = (document: OasDocument, key: string): void => {
  extractedOrigins.get(document)?.delete(key)
}

/** @internal Where the schema at `refPath`/`refName` of `document` comes from. */
export const toSchemaOrigin = (document: OasDocument, { refName, refPath }: RefPlace): RefOrigin =>
  (refPath === '#/components/schemas' ? extractedOrigins.get(document)?.get(refName) : undefined) ?? 'document'

/**
 * @internal
 * `ref` with `origin` as `document` has it: the ref of a model that the
 * engine gives to a model generator.
 */
export const toSubjectRef = (document: OasDocument, ref: RefParts): RefParts => ({
  ...ref,
  origin: toSchemaOrigin(document, ref)
})
