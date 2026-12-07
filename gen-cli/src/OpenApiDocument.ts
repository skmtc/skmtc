import type { GenerateContextType, OasDocument } from '@skmtc/core'
import invariant from 'tiny-invariant'

/** Arguments for {@link OpenApiDocument}. */
type OpenApiDocumentArgs = {
  context: GenerateContextType
}

/**
 * The document that the generator reads. Its entry is an OpenAPI operation
 * entry, so the document is always OpenAPI: a GraphQL document never reaches
 * it.
 */
export class OpenApiDocument {
  value: OasDocument

  constructor({ context }: OpenApiDocumentArgs) {
    const { document } = context

    invariant(document.type === 'oas', 'gen-cli reads an OpenAPI document only')

    this.value = document.value
  }
}
