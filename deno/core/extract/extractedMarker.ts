import type { ExtractedOrigin } from '@/helpers/refFns.ts'

/**
 * The extension that `extractInlineSchemas` writes on each schema it moves
 * into `components.schemas`. Its value is the origin of the schema:
 * `'structure'` or `'root'`. The parser reads it, so a ref to the schema
 * has the origin that it has in a parse of the document as given.
 */
export const EXTRACTED_MARKER = 'x-skmtc-extracted'

const isExtractedOrigin = (value: unknown): value is ExtractedOrigin => value === 'structure' || value === 'root'

/** The origin of each component schema of a document that has {@link EXTRACTED_MARKER}, by its key. */
export const toMarkedSchemaOrigins = (document: unknown): Record<string, ExtractedOrigin> => {
  const schemas = Object(Object(Object(document).components).schemas)

  return Object.fromEntries(
    Object.keys(schemas).flatMap(key => {
      const origin: unknown = Object(schemas[key])[EXTRACTED_MARKER]

      return isExtractedOrigin(origin) ? [[key, origin]] : []
    })
  )
}
