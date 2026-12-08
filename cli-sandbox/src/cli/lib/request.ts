/**
 * What the command line changes in a request of the SDK, before it is built:
 * the parameters that print as `<redacted>` (spec R23), the media type that
 * `--content-type` names (R20), and the form that a raw body is a part of
 * (R19a). The SDK's request function gives the rest.
 */
import { type ApiRequest, multipartBody, type RequestBody, secret } from '@/sdk/lib/request.ts'
import { UsageError } from './exit.ts'

/** The same request, where each query and header parameter with one of these names prints as `<redacted>`. */
export const withSecrets = (request: ApiRequest, names: string[]): ApiRequest => ({
  ...request,
  query: request.query?.map((sent) => names.includes(sent.name) ? secret(sent) : sent),
  headers: request.headers?.map((sent) => names.includes(sent.name) ? secret(sent) : sent),
})

/** The body in one media type. `undefined` when there is no body to send. */
type Encoding = () => RequestBody | undefined

/**
 * The same request, with its body in the media type that `--content-type`
 * names. `encodings` has the media types that the SDK's request function
 * does not send itself. For any other, the request stays as it is.
 */
export const encodedAs = (
  request: ApiRequest,
  contentType: string | undefined,
  encodings: Record<string, Encoding>,
): ApiRequest => {
  const encode = contentType === undefined ? undefined : encodings[contentType]

  return encode === undefined ? request : { ...request, body: encode() }
}

/** Arguments for {@link withParts}. */
type WithPartsArgs = {
  /** The part that `--body` is. */
  payload: string
  /** `--body`, as {@link readRawBody} gives it. */
  file: Blob | undefined
  /** The other parts, by name, each with what its option gave. */
  parts: Record<string, unknown>
}

/**
 * Spec R19a, as cf's `kv keys put --metadata`: with a part option, the body
 * is a multipart form, and `--body` is its payload part. With none, the
 * request stays as it is.
 */
export const withParts = (request: ApiRequest, { payload, file, parts }: WithPartsArgs): ApiRequest => {
  const given = Object.fromEntries(Object.entries(parts).filter(([, value]) => value !== undefined))

  if (Object.keys(given).length === 0) {
    return request
  }

  if (file === undefined) {
    throw new UsageError('The body options are parts of a form: give --body @file or --body - as well.')
  }

  return { ...request, body: multipartBody({ [payload]: file, ...given }) }
}
