/** The errors a generated SDK function throws. */

/** A request that cannot be built from what was given: an empty path value, or no absolute base URL. */
export class RequestError extends Error {
  override name = 'RequestError'
}

/** The request got no response. */
export class NetworkError extends Error {
  override name = 'NetworkError'
}

/** Arguments for {@link ApiError}. */
type ApiErrorArgs = {
  message: string
  status: number
  body: string
}

/** The API answered with a status that is not 2xx. */
export class ApiError extends Error {
  override name = 'ApiError'
  status: number
  /** The response body as text. */
  body: string

  constructor({ message, status, body }: ApiErrorArgs) {
    super(message)

    this.status = status
    this.body = body
  }
}
