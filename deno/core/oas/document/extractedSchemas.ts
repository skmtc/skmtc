import type { OasDocument } from '@/oas/document/Document.ts'
import type { RefParts } from '@/helpers/refFns.ts'

/**
 * @internal
 * The key of each component schema that the parser extracted from an inline
 * position, by document (`OasDocument.addSchemas`). A key, not a schema: a
 * run that gives files early lets a component schema go and builds it again
 * when a generator reads it, and the key stays.
 */
const extractedKeys = new WeakMap<OasDocument, Set<string>>()

/** @internal Records that the parser extracted the component schemas `keys` of `document`. */
export const recordExtractedSchemas = (document: OasDocument, keys: readonly string[]): void => {
  const known = extractedKeys.get(document) ?? new Set()

  keys.forEach(key => known.add(key))
  extractedKeys.set(document, known)
}

/** @internal Forgets the component schema `key` of `document`: the parser removed it. */
export const forgetExtractedSchema = (document: OasDocument, key: string): void => {
  extractedKeys.get(document)?.delete(key)
}

/**
 * @internal
 * True when `ref` names a component schema of `document` that the parser
 * extracted, and did not remove. `OasRef.isExtracted` gives the answer to a
 * generator.
 */
export const isExtractedSchemaRef = (document: OasDocument, { refName, refPath }: RefParts): boolean =>
  refPath === '#/components/schemas' && extractedKeys.get(document)?.has(refName) === true
