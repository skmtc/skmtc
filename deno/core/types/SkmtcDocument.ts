import type { OasDocument } from '@/oas/document/Document.ts'
import type { OpenAPIV3 } from 'openapi-types'

/**
 * A *parsed* source document inside the Skmtc pipeline. It carries the
 * post-parse document object as `value`, tagged by `type`.
 *
 * This shape is the *output* of the parse phase. The pipeline's public
 * entry point ({@link SkmtcDocumentInput}) carries the raw schema source
 * and is converted into this shape inside `CoreContext.toArtifacts`
 * before the generate phase runs.
 */
export type SkmtcParsedDocument = { type: 'oas'; value: OasDocument }

/**
 * Discriminator for the source protocol of a {@link SkmtcParsedDocument}.
 * OpenAPI (`'oas'`) is the only one.
 */
export type SkmtcProtocol = SkmtcParsedDocument['type']

/**
 * Wraps an {@link OasDocument} in {@link SkmtcParsedDocument}.
 *
 * Convenience constructor used by the pipeline when transitioning from
 * the parse phase (which produces an `OasDocument` directly) into the
 * generate phase (which expects the wrapper).
 */
export const toOasParsedDocument = (value: OasDocument): SkmtcParsedDocument => ({
  type: 'oas',
  value
})

/**
 * A *raw* source document accepted by `CoreContext.toArtifacts`. This is
 * the public input shape; the pipeline parses it before handing the
 * post-parse {@link SkmtcParsedDocument} to the generate phase.
 *
 * `value` is an `OpenAPIV3.Document` carrying an OpenAPI 3.0, 3.1 or 3.2
 * document; each is parsed natively by its own parser tree. Swagger 2 is
 * converted to 3.0 by `@skmtc/convert` before reaching `toArtifacts`.
 * 3.1 and 3.2 `webhooks` ride *on* that document as a retained member
 * (the 3.0 base type omits `webhooks`, so it is widened here) — the
 * parser flattens them into {@link OasDocument.webhooks}.
 */
export type SkmtcDocumentInput = {
  type: 'oas'
  value: OpenAPIV3.Document<Record<string, never>> & {
    webhooks?: Record<string, OpenAPIV3.PathItemObject>
  }
}
