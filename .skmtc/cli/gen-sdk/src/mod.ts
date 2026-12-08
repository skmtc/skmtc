import { type Method, type OasOperationEntry, toOasOperationEntry } from '@skmtc/core'
import denoJson from '../deno.json' with { type: 'json' }
import { type EnrichmentSchema, toEnrichmentSchema } from './enrichments.ts'
import { BodyMediaTypes } from './OperationBody.ts'
import { SdkCall } from './SdkCall.ts'

/** The methods an SDK function can send. */
const sdkMethods: readonly Method[] = ['get', 'post', 'put', 'patch', 'delete', 'head']

/**
 * Two functions for each operation, in one file: one that returns its
 * request, and one that sends it and reads the response. The sending
 * function inserts the request function, so the entry inserts only the first.
 */
export const sdkEntry: OasOperationEntry<EnrichmentSchema> = toOasOperationEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,
  // Structure only: a body, when the operation has one, must have a media type that the SDK can encode.
  isSupported({ operation }) {
    return sdkMethods.includes(operation.method) && new BodyMediaTypes({ operation }).supported
  },
  transform({ context, operation, variant }) {
    context.insertOperation({ projection: SdkCall, operation, variant })
  },
})
