/**
 * Builds and sends the request of one command (spec R26 to R30), and keeps a
 * copy with secrets masked for `--dry-run` (spec R23).
 *
 * Adapted from cloudflare/cf `packages/cli/src/api/client.ts`, `fetch.ts` and
 * `path.ts`. Copyright (c) 2020 Cloudflare, Inc. Licensed under MIT or
 * Apache-2.0. Not taken: the Cloudflare response envelope, retries, timeouts.
 */
import process from 'node:process'
import type { BuiltBody, CliBody } from './body.ts'
import { NetworkError, UsageError } from './exit.ts'

/** One way to authenticate (spec R28), as `api.generated.ts` writes it. */
export type CliAuthScheme =
  | { type: 'bearer'; env: string }
  | { type: 'basic'; usernameEnv: string; passwordEnv: string }
  | { type: 'apiKey'; in: 'header' | 'query' | 'cookie'; name: string; env: string }

/** A parameter that every command fills from one global option, then one environment variable (spec R8). */
export type CliContextParameter = {
  wire: string
  /** The global option's long name. */
  option: string
  /** Commander's attribute name for the option. */
  attribute: string
  env: string
}

/**
 * A pair of path parameters that context parameters fill (spec R8a), as cf
 * fills `{account_or_zone}/{account_or_zone_id}`.
 */
export type CliScopeParameter = {
  /** The path parameter that takes the scope's value: `accounts`. */
  wire: string
  /** The path parameter that takes the scope's context value. */
  id: string
  /** The first is the default. Another is used only when its context option is on the command line. */
  scopes: { value: string; context: string }[]
}

/** What the program knows about the API, from `api.generated.ts`. */
export type CliApi = {
  /** `servers[0].url`, with the defaults of its variables. */
  baseUrl: string
  /** `<PREFIX>` of every environment variable (spec R27). */
  envPrefix: string
  /** By scheme name. */
  auth: Record<string, CliAuthScheme>
  context: CliContextParameter[]
  scopes: CliScopeParameter[]
}

/** One positional: its wire name and its name on the command line. */
export type CliPositionalInput = {
  wire: string
  cli: string
}

/** One option: commander's attribute name, the wire name, its path and the long name. */
export type CliOptionInput = {
  attribute: string
  wire: string
  /** A parameter's is its name alone. */
  path: string[]
  cli: string
}

/** One query parameter, in the order it is sent. */
export type CliQueryParameter = {
  name: string
  /** `a=1&a=2` when true, `a=1,2` when false (OpenAPI `form` style). */
  explode: boolean
}

/** The request one command sends, as its generated action passes it. */
export type CliRequest = {
  /** The command path below the program: `d1 list`. */
  command: string
  method: string
  /** The path template: `/accounts/{account_id}/d1/database`. */
  path: string
  positionals: CliPositionalInput[]
  options: CliOptionInput[]
  query: CliQueryParameter[]
  headers: string[]
  /** Alternatives, each a list of scheme names. `[]` sends no credentials. */
  security: string[][]
  /** Wire names whose values print as `***`. */
  sensitive: string[]
  /** The body, or `null` when the operation takes none. */
  body: CliBody | null
  /**
   * The confirmation sentence (spec R21): `''` when the command asks with no
   * sentence, `null` when it does not ask.
   */
  confirm: string | null
  /** Whether the command has `--text`: its output is binary (spec R33a). */
  text: boolean
}

/** A request as `--dry-run` prints it. */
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

/** Adds a built body to a built request, with its `content-type` (spec R19, R20). */
export const withBody = (request: BuiltRequest, body: BuiltBody | undefined): BuiltRequest => {
  if (body === undefined) {
    return request
  }

  const contentType: Record<string, string> = body.contentType === undefined ? {} : { 'content-type': body.contentType }

  return {
    ...request,
    headers: { ...request.headers, ...contentType },
    body: body.init,
    printable: {
      ...request.printable,
      headers: { ...request.printable.headers, ...contentType },
      body: body.printable,
    },
  }
}

/** Arguments for {@link buildRequest}. */
type BuildRequestArgs = {
  api: CliApi
  request: CliRequest
  /** Every value the command was given, by wire name. */
  values: Record<string, unknown>
  /** `--base-url`, when it was given. */
  baseUrl: string | undefined
}

/** One header or query value as text: arrays joined with commas, as OpenAPI `simple` style writes them. */
const toText = (value: unknown): string => Array.isArray(value) ? value.map((item) => `${item}`).join(',') : `${value}`

/** The query pairs of one parameter, in OpenAPI's default `form` style. */
const toQueryPairs = (name: string, value: unknown, explode: boolean): [string, string][] => {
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

/** The first alternative whose credentials are all set, or none (spec R30: a missing credential does not stop the request). */
const toCredentials = (api: CliApi, security: string[][]): CliAuthScheme[] => {
  const alternatives = security.map((names) =>
    names.flatMap((name) => api.auth[name] === undefined ? [] : [api.auth[name]])
  )

  const isSet = (scheme: CliAuthScheme): boolean =>
    scheme.type === 'basic'
      ? process.env[scheme.usernameEnv] !== undefined && process.env[scheme.passwordEnv] !== undefined
      : process.env[scheme.env] !== undefined

  return alternatives.find((schemes) => schemes.every(isSet)) ?? []
}

/**
 * Fills the path, writes the query and the headers, and adds credentials
 * from the environment. A path value that is missing or empty is a usage
 * error (spec R9).
 */
export const buildRequest = ({ api, request, values, baseUrl }: BuildRequestArgs): BuiltRequest => {
  const base = baseUrl ?? process.env[`${api.envPrefix}_BASE_URL`] ?? api.baseUrl

  if (!/^https?:\/\//.test(base)) {
    throw new UsageError(`No absolute base URL. Set --base-url, or ${api.envPrefix}_BASE_URL.`)
  }

  const path = request.path.replace(/\{([^}]+)\}/g, (_placeholder, wire: string) => {
    const value = values[wire]

    if (value === undefined || value === null || `${value}` === '') {
      throw new UsageError(`The path parameter ${wire} is empty.`)
    }

    return encodeURIComponent(`${value}`)
  })

  const query = new URLSearchParams()
  const printableQuery = new URLSearchParams()

  for (const { name, explode } of request.query) {
    const value = values[name]

    if (value === undefined || value === null) {
      continue
    }

    for (const [key, text] of toQueryPairs(name, value, explode)) {
      query.append(key, text)
      printableQuery.append(key, request.sensitive.includes(name) ? '***' : text)
    }
  }

  const headers: Record<string, string> = { accept: 'application/json' }
  const printableHeaders: Record<string, string> = { accept: 'application/json' }

  for (const name of request.headers) {
    const value = values[name]

    if (value !== undefined && value !== null) {
      headers[name.toLowerCase()] = toText(value)
      printableHeaders[name.toLowerCase()] = request.sensitive.includes(name) ? '***' : toText(value)
    }
  }

  for (const scheme of toCredentials(api, request.security)) {
    if (scheme.type === 'bearer') {
      headers.authorization = `Bearer ${process.env[scheme.env]}`
      printableHeaders.authorization = 'Bearer ***'
    } else if (scheme.type === 'basic') {
      headers.authorization = `Basic ${btoa(`${process.env[scheme.usernameEnv]}:${process.env[scheme.passwordEnv]}`)}`
      printableHeaders.authorization = 'Basic ***'
    } else if (scheme.in === 'query') {
      query.append(scheme.name, `${process.env[scheme.env]}`)
      printableQuery.append(scheme.name, '***')
    } else if (scheme.in === 'cookie') {
      headers.cookie = `${scheme.name}=${process.env[scheme.env]}`
      printableHeaders.cookie = `${scheme.name}=***`
    } else {
      headers[scheme.name.toLowerCase()] = `${process.env[scheme.env]}`
      printableHeaders[scheme.name.toLowerCase()] = '***'
    }
  }

  const url = `${base.replace(/\/+$/, '')}${path}`
  const search = query.toString()
  const printableSearch = printableQuery.toString()

  return {
    method: request.method,
    url: search === '' ? url : `${url}?${search}`,
    headers,
    printable: {
      method: request.method,
      url: printableSearch === '' ? url : `${url}?${printableSearch}`,
      headers: printableHeaders,
    },
  }
}

/** Sends a built request. No response at all is a `NetworkError` (exit code 3). */
export const sendRequest = async ({ method, url, headers, body }: BuiltRequest): Promise<Response> => {
  try {
    return await fetch(url, { method, headers, body })
  } catch (error) {
    throw new NetworkError(`No response from ${method} ${url}: ${error instanceof Error ? error.message : `${error}`}`)
  }
}
