import type { GenerateContextType, OasDocument } from '@skmtc/core'
import invariant from 'tiny-invariant'

/** Arguments for {@link toOpenApiDocument}. */
type ToOpenApiDocumentArgs = {
  context: GenerateContextType
}

/**
 * The document that the generator reads. Its entry is an OpenAPI operation
 * entry, so the document is always OpenAPI: a GraphQL document never reaches
 * it.
 */
export const toOpenApiDocument = ({ context }: ToOpenApiDocumentArgs): OasDocument => {
  const { document } = context

  invariant(document.type === 'oas', 'gen-cli reads an OpenAPI document only')

  return document.value
}
