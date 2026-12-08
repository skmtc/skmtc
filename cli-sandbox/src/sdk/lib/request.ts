/**
 * The request of one operation: what a generated request function returns,
 * how it is built with the base URL and the credentials, how it is sent, and
 * how its response is read. A built request keeps a copy with secrets
 * masked, for a log or a dry run.
 *
 * Adapted from cloudflare/cf `packages/cli/src/api/client.ts`, `fetch.ts` and
 * `path.ts`. Copyright (c) 2020 Cloudflare, Inc. Licensed under MIT or
 * Apache-2.0. Not taken: the Cloudflare response envelope, retries, timeouts.
 */
import process from 'node:process'
import { ApiError, NetworkError, RequestError } from './errors.ts'

/** What a secret prints as, as in cloudflare/cf (`packages/cli/src/lib/dry-run.ts`). */
export const REDACTED = '<redacted>'

/** One way to authenticate, as `api.generated.ts` writes it. */
export type AuthScheme =
  | { type: 'bearer'; env: string }
  | { type: 'basic'; usernameEnv: string; passwordEnv: string }
  | { type: 'apiKey'; in: 'header' | 'query' | 'cookie'; name: string; env: string }

/** What the SDK knows about the API, from `api.generated.ts`. */
export type Api = {
  /** `servers[0].url`, with the defaults of its variables. */
  baseUrl: string
  /** `<PREFIX>` of every environment variable. */
  envPrefix: string
  /** By scheme name. */
  auth: Record<string, AuthScheme>
}

/** Where a request is sent: the API from `api.generated.ts`, and a base URL in place of its own. */
export type ApiClient = {
  api: Api
  baseUrl?: string
}

/** One query parameter with its value, in the order it is sent. */
export type QueryValue = {
  name: string
  value: unknown
  /** `a=1&a=2` when true, `a=1,2` when false (OpenAPI `form` style). */
  explode: boolean
  /** Whether the value prints as `<redacted>`. */
  sensitive: boolean
}

/** One header parameter with its value. */
export type HeaderValue = {
  name: string
  value: unknown
  /** Whether the value prints as `<redacted>`. */
  sensitive: boolean
}

/** The body of a request, encoded, and the same body as a value, for a caller that prints the request. */
export type RequestBody = {
  init: BodyInit
  /** `undefined` for a multipart body: `fetch` writes the type with its boundary. */
  contentType: string | undefined
  printable: unknown
}

/**
 * One request of one operation, as its generated request function returns
 * it: the path is filled, and each query and header parameter has its value.
 * It has no base URL and no credentials: `buildRequest` adds them.
 */
export type ApiRequest = {
  method: string
  /** The path with its values in place: `/accounts/abc/d1/database`. */
  path: string
  /** Left out when the operation has no query parameters. */
  query?: QueryValue[]
  /** Left out when the operation has no header parameters. */
  headers?: HeaderValue[]
  /**
   * Alternatives, each a list of schemes from `api.auth`, so a scheme the
   * API does not have is a type error. `[]` sends no credentials.
   */
  security: AuthScheme[][]
  /** Left out when the operation has no body. `undefined` when an optional body is not given. */
  body?: RequestBody
}

/** One path value, encoded. A value that is missing or empty is a `RequestError`. */
export const segment = (name: string, value: unknown): string => {
  if (value === undefined || value === null || `${value}` === '') {
    throw new RequestError(`The path parameter ${name} is empty.`)
  }

  return encodeURIComponent(`${value}`)
}

/** A query parameter sent as `a=1&a=2` (OpenAPI `form` style, `explode: true`). */
export const exploded = (name: string, value: unknown): QueryValue => ({ name, value, explode: true, sensitive: false })

/** A query parameter sent as `a=1,2` (OpenAPI `form` style, `explode: false`). */
export const joined = (name: string, value: unknown): QueryValue => ({ name, value, explode: false, sensitive: false })

/** A header parameter. */
export const header = (name: string, value: unknown): HeaderValue => ({ name, value, sensitive: false })

/** The same query or header parameter, with a value that prints as `<redacted>`. */
export const secret = <Sent extends QueryValue | HeaderValue>(sent: Sent): Sent => ({ ...sent, sensitive: true })

/** A JSON body. An optional body that is not given (`undefined`) is no body. */
export const jsonBody = (value: unknown, contentType = 'application/json'): RequestBody | undefined =>
  value === undefined ? undefined : { init: JSON.stringify(value), contentType, printable: value }

/** One value of a form as text. As in cf's client, an object or an array is written as JSON. */
const toFormText = (value: unknown): string =>
  typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)

/** The properties of a form that have a value. */
const toFormEntries = (value: object): [string, unknown][] =>
  Object.entries(value).filter(([, item]) => item !== undefined && item !== null)

/**
 * An `application/x-www-form-urlencoded` body. An array is sent as one pair
 * for each item.
 */
export const formBody = (value: object | undefined): RequestBody | undefined => {
  if (value === undefined) {
    return undefined
  }

  const form = new URLSearchParams()

  for (const [key, item] of toFormEntries(value)) {
    for (const one of Array.isArray(item) ? item : [item]) {
      form.append(key, toFormText(one))
    }
  }

  return { init: form.toString(), contentType: 'application/x-www-form-urlencoded', printable: value }
}

/** Whether a value is a list of files: each is a part of its own. */
const isFileList = (value: unknown): value is Blob[] =>
  Array.isArray(value) && value.length > 0 && value.every((item) => item instanceof Blob)

/** A file part as a caller prints it: `@name` for a `File`, else its size. */
const toPrintablePart = (value: unknown): unknown => {
  if (isFileList(value)) {
    return value.map(toPrintablePart)
  }

  if (value instanceof File) {
    return `@${value.name}`
  }

  return value instanceof Blob ? `<${value.size} bytes>` : value
}

/**
 * A `multipart/form-data` body. A `Blob` is a file part, and a `File` keeps
 * its name. A list of them is one part for each. Any other value is a text
 * part.
 */
export const multipartBody = (value: object | undefined): RequestBody | undefined => {
  if (value === undefined) {
    return undefined
  }

  const form = new FormData()

  for (const [key, item] of toFormEntries(value)) {
    for (const part of isFileList(item) ? item : [item]) {
      if (part instanceof Blob) {
        form.append(key, part)
      } else {
        form.append(key, toFormText(part))
      }
    }
  }

  return {
    init: form,
    contentType: undefined,
    printable: Object.fromEntries(toFormEntries(value).map(([key, item]) => [key, toPrintablePart(item)])),
  }
}

/** A body sent as it is: text, or the bytes of a `Blob`. */
export const rawBody = (value: string | Blob | undefined, contentType: string): RequestBody | undefined =>
  value === undefined
    ? undefined
    : { init: value, contentType, printable: typeof value === 'string' ? value : `<${value.size} bytes>` }

/**
 * A request with its credentials and its secret parameters masked. Its body
 * is not masked: the SDK does not know which body properties are secret.
 */
export type PrintableRequest = {
  method: string
  url: string
  headers: Record<string, string>
  body?: unknown
}

/** A request ready to send, and the same request with secrets masked. */
export type BuiltRequest = {
  method: string
  url: string
  headers: Record<string, string>
  body?: BodyInit
  printable: PrintableRequest
}

/** One header or query value as text: arrays joined with commas, as OpenAPI `simple` style writes them. */
const toText = (value: unknown): string => Array.isArray(value) ? value.map((item) => `${item}`).join(',') : `${value}`

/** The query pairs of one parameter, in OpenAPI's default `form` style. */
const toQueryPairs = ({ name, value, explode }: QueryValue): [string, string][] => {
  if (Array.isArray(value)) {
    return explode ? value.map((item) => [name, `${item}`]) : [[name, value.map((item) => `${item}`).join(',')]]
  }

  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value)

    return explode
      ? entries.map(([key, item]) => [key, `${item}`])
      : [[name, entries.flatMap(([key, item]) => [key, `${item}`]).join(',')]]
  }

  return [[name, `${value}`]]
}

/** The first alternative whose credentials are all set, or none: a missing credential does not stop the request. */
const toCredentials = (security: AuthScheme[][]): AuthScheme[] => {
  const isSet = (scheme: AuthScheme): boolean =>
    scheme.type === 'basic'
      ? process.env[scheme.usernameEnv] !== undefined && process.env[scheme.passwordEnv] !== undefined
      : process.env[scheme.env] !== undefined

  return security.find((schemes) => schemes.every(isSet)) ?? []
}

const isGiven = ({ value }: QueryValue | HeaderValue): boolean => value !== undefined && value !== null

/**
 * A request ready to send: the base URL, the query string, the headers, the
 * credentials from the environment, and the body.
 */
export const buildRequest = ({ api, baseUrl }: ApiClient, request: ApiRequest): BuiltRequest => {
  const base = baseUrl ?? process.env[`${api.envPrefix}_BASE_URL`] ?? api.baseUrl

  if (!/^https?:\/\//.test(base)) {
    throw new RequestError(`No absolute base URL. Set baseUrl, or ${api.envPrefix}_BASE_URL.`)
  }

  const query = new URLSearchParams()
  const printableQuery = new URLSearchParams()

  for (const sent of (request.query ?? []).filter(isGiven)) {
    for (const [key, text] of toQueryPairs(sent)) {
      query.append(key, text)
      printableQuery.append(key, sent.sensitive ? REDACTED : text)
    }
  }

  const headers: Record<string, string> = { accept: 'application/json' }
  const printableHeaders: Record<string, string> = { accept: 'application/json' }

  for (const { name, value, sensitive } of (request.headers ?? []).filter(isGiven)) {
    headers[name.toLowerCase()] = toText(value)
    printableHeaders[name.toLowerCase()] = sensitive ? REDACTED : toText(value)
  }

  for (const scheme of toCredentials(request.security)) {
    if (scheme.type === 'bearer') {
      headers.authorization = `Bearer ${process.env[scheme.env]}`
      printableHeaders.authorization = `Bearer ${REDACTED}`
    } else if (scheme.type === 'basic') {
      headers.authorization = `Basic ${btoa(`${process.env[scheme.usernameEnv]}:${process.env[scheme.passwordEnv]}`)}`
      printableHeaders.authorization = `Basic ${REDACTED}`
    } else if (scheme.in === 'query') {
      query.append(scheme.name, `${process.env[scheme.env]}`)
      printableQuery.append(scheme.name, REDACTED)
    } else if (scheme.in === 'cookie') {
      headers.cookie = `${scheme.name}=${process.env[scheme.env]}`
      printableHeaders.cookie = `${scheme.name}=${REDACTED}`
    } else {
      headers[scheme.name.toLowerCase()] = `${process.env[scheme.env]}`
      printableHeaders[scheme.name.toLowerCase()] = REDACTED
    }
  }

  const url = `${base.replace(/\/+$/, '')}${request.path}`
  const search = query.toString()
  const printableSearch = printableQuery.toString()

  const built: BuiltRequest = {
    method: request.method,
    url: search === '' ? url : `${url}?${search}`,
    headers,
    printable: {
      method: request.method,
      url: printableSearch === '' ? url : `${url}?${printableSearch}`,
      headers: printableHeaders,
    },
  }

  if (request.body === undefined) {
    return built
  }

  const { init, contentType, printable } = request.body
  // With no content type, `fetch` writes it: a multipart type carries the boundary of the form.
  const typed: Record<string, string> = contentType === undefined ? {} : { 'content-type': contentType }

  return {
    ...built,
    headers: { ...headers, ...typed },
    body: init,
    printable: { ...built.printable, headers: { ...printableHeaders, ...typed }, body: printable },
  }
}

/** Sends a built request. No response at all is a `NetworkError`. */
export const sendRequest = async ({ method, url, headers, body }: BuiltRequest): Promise<Response> => {
  try {
    return await fetch(url, { method, headers, body })
  } catch (error) {
    throw new NetworkError(`No response from ${method} ${url}: ${error instanceof Error ? error.message : `${error}`}`)
  }
}

/** The response, when its status is 2xx. Any other status is an `ApiError` with the body the API sent. */
const toSuccess = async (response: Response): Promise<Response> => {
  if (response.ok) {
    return response
  }

  throw new ApiError({
    message: `${response.status} ${response.statusText} from ${response.url}`,
    status: response.status,
    body: await response.text(),
  })
}

/** The JSON of a response with a 2xx status, for the operation's response schema to parse. */
export const readJson = async (response: Response): Promise<unknown> => (await toSuccess(response)).json()

/** For an operation whose response has no schema: checks the status, and reads nothing. */
export const readNothing = async (response: Response): Promise<void> => {
  await (await toSuccess(response)).body?.cancel()
}
