import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import { MdSnippet } from '@skmtc/gen-md-types'
import type { EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

/** The options an operation's document is inserted with. */
export type OperationDocOptions = {
  /** The document's path, unique among the run's documents (see `toDocumentPath`). */
  documentPath: string
}

/**
 * The base of an operation's document: one Markdown file per operation, at the
 * path the transform gives it. Method and path name it, so no component
 * schema's name can collide with it.
 */
export const OperationDocBase = toOasOperationProjectionBase<EnrichmentSchema, IdentifierType, OperationDocOptions>(
  MdSnippet,
  {
    id: denoJson.name,
    toIdentifierName: ({ operation }) => `${operation.method.toUpperCase()} ${operation.path}`,
    toIdentifierType: (): IdentifierType => ({ type: 'document' }),
    toExportPath: ({ options }) => options.documentPath
  }
)
