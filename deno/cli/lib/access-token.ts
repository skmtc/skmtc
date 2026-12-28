/**
 * The Cloudflare Access service token for the `local` and `staging` hubs
 * (`lib/hub-env.ts`). Access closes both to every request with no session. A
 * request that carries the service token's two headers passes Access with no
 * browser. Each hub has its own token, so the variables hold the one of the
 * hub in use.
 *
 * The headers go only to the hosts that Access covers for the hubs, never
 * to another host, also not across a redirect.
 */

import { EnvVariableError, readEnv } from '@/lib/env.ts'

export type AccessCredentials = {
  clientId: string
  clientSecret: string
}

/** The domains of the local tunnel and of staging that Access covers, with their subdomains. */
const ACCESS_DOMAINS = ['skmtc.co.uk', 'skmtc.xyz', 'skmtc.net'] as const

const MAX_REDIRECTS = 20

/** The headers that describe a request body: a redirect that drops the body drops them too. */
const BODY_HEADERS = [
  'content-encoding',
  'content-language',
  'content-location',
  'content-type',
] as const

/** Whether `url` is an https host that Access covers. */
export const isAccessProtected = (url: URL): boolean =>
  url.protocol === 'https:' &&
  url.port === '' &&
  url.username === '' &&
  url.password === '' &&
  ACCESS_DOMAINS.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`))

/** The credentials from the environment, or `undefined` when neither variable is set. */
export const readAccessCredentials = (): AccessCredentials | undefined => {
  const clientId = readEnv('CF_ACCESS_CLIENT_ID')
  const clientSecret = readEnv('CF_ACCESS_CLIENT_SECRET')
  if (clientId === undefined && clientSecret === undefined) return undefined
  if (clientId === undefined) {
    throw new EnvVariableError(
      'CF_ACCESS_CLIENT_ID',
      'it is unset while CF_ACCESS_CLIENT_SECRET is set',
    )
  }
  if (clientSecret === undefined) {
    throw new EnvVariableError(
      'CF_ACCESS_CLIENT_SECRET',
      'it is unset while CF_ACCESS_CLIENT_ID is set',
    )
  }
  return { clientId, clientSecret }
}

const toUrl = (input: string | URL | Request): URL =>
  new URL(input instanceof Request ? input.url : input)

const isRedirect = (status: number): boolean => [301, 302, 303, 307, 308].includes(status)

/**
 * The request that follows a redirect, as the Fetch standard makes it: 303,
 * and 301 or 302 after a POST, become a GET with no body and no body headers,
 * and a redirect to another origin drops `Authorization`, so the hub token
 * stays with the hub.
 */
const toRedirectInit = (
  status: number,
  init: RequestInit,
  from: URL,
  to: URL,
): RequestInit => {
  const method = (init.method ?? 'GET').toUpperCase()
  const toGet = status === 303 ||
    ((status === 301 || status === 302) && method === 'POST')
  const headers = new Headers(init.headers)
  if (from.origin !== to.origin) headers.delete('authorization')
  if (toGet) BODY_HEADERS.forEach((name) => headers.delete(name))
  return toGet
    ? { ...init, headers, method: method === 'HEAD' ? 'HEAD' : 'GET', body: undefined }
    : { ...init, headers }
}

/**
 * `inner`, adding the service token's headers to each request for a host
 * that Access covers. Such a request follows its redirects here, so a
 * redirect to another host gets the request without the headers.
 */
export const withAccessHeaders = (
  inner: typeof fetch,
  credentials: AccessCredentials,
): typeof fetch => {
  const send = async (
    url: URL,
    init: RequestInit,
    redirectsLeft: number,
  ): Promise<Response> => {
    if (!isAccessProtected(url)) return inner(url, init)

    const headers = new Headers(init.headers)
    headers.set('CF-Access-Client-Id', credentials.clientId)
    headers.set('CF-Access-Client-Secret', credentials.clientSecret)
    const response = await inner(url, { ...init, headers, redirect: 'manual' })

    const location = response.headers.get('location')
    if (!isRedirect(response.status) || location === null) return response
    if (redirectsLeft === 0) {
      throw new TypeError(`Too many redirects from ${url.origin}`)
    }

    await response.body?.cancel()
    const next = new URL(location, url)
    return send(next, toRedirectInit(response.status, init, url, next), redirectsLeft - 1)
  }

  return (input, init) => {
    const url = toUrl(input)
    // A caller that handles redirects itself gets the response as it is.
    const followsRedirects = (init?.redirect ??
      (input instanceof Request ? input.redirect : 'follow')) === 'follow'
    if (!isAccessProtected(url)) return inner(input, init)

    const requestInit: RequestInit = input instanceof Request
      ? {
        method: input.method,
        headers: input.headers,
        body: input.body,
        signal: input.signal,
        redirect: input.redirect,
        ...init,
      }
      : { ...init }
    if (!followsRedirects) {
      const headers = new Headers(requestInit.headers)
      headers.set('CF-Access-Client-Id', credentials.clientId)
      headers.set('CF-Access-Client-Secret', credentials.clientSecret)
      return inner(url, { ...requestInit, headers })
    }
    return send(url, requestInit, MAX_REDIRECTS)
  }
}

/**
 * Sends the service token from the environment with every request of this
 * process to a host that Access covers. Does nothing when neither variable
 * is set.
 */
export const installAccessToken = (): void => {
  const credentials = readAccessCredentials()
  if (credentials === undefined) return
  globalThis.fetch = withAccessHeaders(globalThis.fetch, credentials)
}
