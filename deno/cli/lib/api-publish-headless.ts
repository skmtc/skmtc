/**
 * Headless `api publish` — add an OpenAPI document to a hub API as a revision.
 *
 * Standalone: it reads `<file>` against the current directory, or downloads
 * a URL, and needs no Skmtc workspace. The document goes to the hub through
 * an upload URL (`sendApiUpload`, `@/lib/schema-upload.ts`), and
 * `POST /v1/apis/publish/from-upload` publishes it: with a visibility in
 * `publish` mode, which creates the API when it is missing, and without one
 * in `revision` mode, which never creates an API.
 *
 * A linked repository token (GitHub Actions) cannot use an upload URL, so its
 * publish sends the bytes in the request: with a visibility to
 * `POST /v1/apis/publish`, and without one to
 * `POST /v1/apis/{account}/{api}/revisions`. `apiImportHeadless` creates an API from a URL the hub follows.
 * `runApiPublish` in `commands/api.ts` picks the route.
 */

import {
  publishSchemaUpload,
  type PublishSchemaUploadBody,
  storeSchemaUpload
} from '@/lib/schema-upload.ts'
import { resolve } from '@std/path/resolve'
import { type HubEnv, toLoginCommand } from '@/lib/hub-env.ts'
import { toScopedPath } from '@/lib/scoped-name.ts'
import type { HubTarget } from '@/lib/hub-token.ts'

type Scoped = { account: string; slug: string }

export const API_VISIBILITIES = ['public', 'private'] as const

export type ApiVisibility = (typeof API_VISIBILITIES)[number]

export type ApiPublishFailureCode =
  | 'file-unreadable'
  | 'url-unreadable'
  | 'bad-request'
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'conflict'
  | 'invalid-document'
  | 'network'
  | 'hub-error'
  | 'oidc-token'
  | 'oidc-exchange'

export type ApiErrorDetail = { field?: string; message: string }

export type ApiPublishFailure = {
  type: 'failed'
  code: ApiPublishFailureCode
  status?: number
  message: string
  requestId?: string
  details?: ApiErrorDetail[]
}

/**
 * `explicit`: from `--token`, `$SKMTC_HUB_TOKEN` or `skmtc login`. `oidc`: a
 * linked repository token, from a GitHub Actions OIDC token.
 */
export type ApiPublishTokenSource = 'explicit' | 'oidc'

/** The hub a publish was sent to, or would have been. */
export type ApiPublishTarget = Pick<HubTarget, 'origin' | 'env'>

/** A failed publish, with the hub it targeted. */
export type ApiPublishFailed = ApiPublishFailure & ApiPublishTarget

export type ApiPublishResult =
  | ({
      type: 'published'
      api: Scoped
      /** The revision's content ref. */
      revision: string
      url: string
      /** The hub already had these bytes; no revision was added. */
      deduped: boolean
      /** The publish created the API. */
      created: boolean
    } & ApiPublishTarget)
  | ApiPublishFailed

/**
 * The publish ends within this time. It uploads the whole document and the
 * hub parses it, so it gets longer than the sign-in requests.
 */
const PUBLISH_TIMEOUT_MS = 120_000

/** The download of a URL for `publish <url> --no-refetch`. */
const DOWNLOAD_TIMEOUT_MS = 120_000

type ApiPublishArgs = {
  /** The document, from `readPublishFile`. */
  bytes: Uint8Array<ArrayBuffer>
  /** The document's file name, from `readPublishFile`. */
  filename: string
  api: Scoped
  /** Set: the create route, for a missing API. Unset: the revisions route. */
  visibility?: ApiVisibility
  /**
   * The file is at the hub already, from `sendApiUpload`: publish that upload
   * and send no bytes. Unset for a linked repository token, which sends the
   * bytes in the request.
   */
  uploadId?: string
  /** Where these bytes can be fetched. */
  originUrl?: string
  /** `false`: the hub records `originUrl` with refetch off. Unset: the hub's default. */
  originRefetch?: false
  token: string
  tokenSource: ApiPublishTokenSource
  origin: string
  env: HubEnv
  timeoutMs?: number
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const errorMessage = (err: unknown): string =>
  err instanceof Error ? err.message : String(err)

/**
 * For `res.json().catch(...)`: an unreadable body counts as no body, but a
 * timeout while reading it goes on to the caller's catch, as for the headers.
 */
export const rethrowTimeout = (error: unknown): undefined => {
  if (isTimeoutError(error)) throw error
  return undefined
}

/** Whether `error` is the abort of an `AbortSignal.timeout`. */
export const isTimeoutError = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'TimeoutError'

const STATUS_CODES: Record<number, ApiPublishFailureCode> = {
  400: 'bad-request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not-found',
  409: 'conflict',
  422: 'invalid-document'
}

/** The request URL: the create route with a visibility, else the revisions route. */
export const toApiPublishUrl = ({
  api,
  visibility,
  originUrl,
  originRefetch,
  filename,
  origin
}: {
  api: Scoped
  visibility?: ApiVisibility
  originUrl?: string
  originRefetch?: false
  filename: string
  origin: string
}): string => {
  const optionalOriginUrl = originUrl
    ? [['originUrl', originUrl], ...(originRefetch === false ? [['originRefetch', 'false']] : [])]
    : []
  if (visibility) {
    const query = new URLSearchParams([
      ['owner', api.account],
      ['slug', api.slug],
      ['visibility', visibility],
      ['filename', filename],
      ...optionalOriginUrl
    ])
    return `${origin}/v1/apis/publish?${query}`
  }
  const query = new URLSearchParams([['filename', filename], ...optionalOriginUrl])
  return `${origin}/v1/apis/${toScopedPath(api)}/revisions?${query}`
}

/**
 * The hub's `ApiError` body, when the response carries one. Any other body,
 * such as a gateway's HTML page, yields nothing.
 */
export const readApiError = async (
  res: Response
): Promise<{ message?: string; requestId?: string; details?: ApiErrorDetail[] }> => {
  const text = await res.text()
  try {
    const body: unknown = JSON.parse(text)
    if (!isObject(body)) return {}
    const details = Array.isArray(body.details)
      ? body.details
          .filter(isObject)
          .flatMap(detail =>
            typeof detail.message === 'string'
              ? [
                  typeof detail.field === 'string'
                    ? { field: detail.field, message: detail.message }
                    : { message: detail.message }
                ]
              : []
          )
      : []
    return {
      message: typeof body.message === 'string' ? body.message : undefined,
      requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
      details: details.length > 0 ? details : undefined
    }
  } catch {
    return {}
  }
}

export const toSentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`)

/**
 * What to do next, for the failures the caller can fix. A linked repository
 * token gets none: signing in or another token is not the fix in CI.
 */
const toHint = (
  code: ApiPublishFailureCode,
  {
    api,
    env,
    tokenSource,
    scope
  }: { api: Scoped; env: HubEnv; tokenSource: ApiPublishTokenSource; scope: PublishScope }
): string | undefined => {
  if (tokenSource === 'oidc') return undefined
  switch (code) {
    case 'unauthorized':
      return `Sign in again with \`${toLoginCommand(env)}\`, or pass a valid --token.`
    case 'forbidden':
      return (
        `The token needs the ${scope} scope and write access to @${api.account}. ` +
        `Run \`${toLoginCommand(env)}\`, or pass a token that has them.`
      )
    default:
      return undefined
  }
}

/** The scope a route needs: the upload routes and the import route differ. */
type PublishScope = 'publish:schemas' | 'write:catalog'

/** A missing API, for a publish that may not create it. */
const toApiNotFoundMessage = (api: Scoped): string =>
  `API @${api.account}/${api.slug} not found, or you cannot see it. Check the name.`

/** The lead sentence the CLI writes itself, in place of the hub's message. */
const toOwnLead = (
  code: ApiPublishFailureCode,
  {
    api,
    visibility,
    tokenSource
  }: { api: Scoped; visibility?: ApiVisibility; tokenSource: ApiPublishTokenSource }
): string | undefined => {
  if (tokenSource === 'oidc') {
    switch (code) {
      case 'unauthorized':
        return 'The linked repository token was refused: it expired or its link was removed. Run the job again.'
      case 'not-found':
        return `API @${api.account}/${api.slug} not found. The first publish needs \`skmtc login\` or a PAT.`
      default:
        return undefined
    }
  }
  return code === 'not-found' && !visibility ? toApiNotFoundMessage(api) : undefined
}

const toFailure = async (
  res: Response,
  {
    api,
    visibility,
    env,
    tokenSource,
    origin,
    scope = 'publish:schemas'
  }: {
    api: Scoped
    visibility?: ApiVisibility
    env: HubEnv
    tokenSource: ApiPublishTokenSource
    origin: string
    scope?: PublishScope
  }
): Promise<ApiPublishFailed> => {
  const code = STATUS_CODES[res.status] ?? 'hub-error'
  const apiError = await readApiError(res)
  const lead =
    toOwnLead(code, { api, visibility, tokenSource }) ??
    apiError.message ??
    `the hub answered ${res.status}`
  const hint = toHint(code, { api, env, tokenSource, scope })
  return {
    type: 'failed',
    code,
    status: res.status,
    message: hint ? `${toSentence(lead)} ${hint}` : lead,
    requestId: apiError.requestId,
    details: apiError.details,
    origin,
    env
  }
}

/** Read the success body (`ImportApiResult`). */
const toPublished = (
  body: unknown,
  status: number,
  { origin, env }: ApiPublishTarget
): ApiPublishResult => {
  const api = isObject(body) && isObject(body.api) ? body.api : undefined
  const owner = api && isObject(api.owner) ? api.owner.handle : undefined
  const slug = api?.slug
  const revision = isObject(body) && isObject(body.revision) ? body.revision : undefined
  const contentRef = revision?.contentRef
  const url = revision?.htmlUrl
  if (
    !isObject(body) ||
    typeof owner !== 'string' ||
    typeof slug !== 'string' ||
    typeof contentRef !== 'string' ||
    typeof url !== 'string'
  ) {
    return {
      type: 'failed',
      code: 'hub-error',
      status,
      message: 'the hub accepted the document, but its answer had no API or revision',
      origin,
      env
    }
  }
  return {
    type: 'published',
    api: { account: owner, slug },
    revision: contentRef,
    url,
    deduped: body.deduped === true,
    created: body.isNewApi === true,
    origin,
    env
  }
}

/** Read `<file>` and take its file name. The caller reads it before any sign-in. */
export const readPublishFile = async (
  file: string
): Promise<
  { type: 'read'; bytes: Uint8Array<ArrayBuffer>; filename: string } | ApiPublishFailure
> => {
  // Against the current directory, never a `.skmtc` ancestor: the command
  // needs no workspace.
  const path = resolve(Deno.cwd(), file)
  const read = await Deno.readFile(path).then(
    bytes => ({ bytes }),
    (err: unknown) => ({ error: errorMessage(err) })
  )
  if ('error' in read) {
    return {
      type: 'failed',
      code: 'file-unreadable',
      message: `cannot read "${file}" (${path}): ${read.error}`
    }
  }
  // Both separators: a Windows-style `schemas\api.json` has no `/`. The hub
  // reads the extension to tell JSON from YAML.
  const filename = file.split(/[\\/]/).pop() || 'openapi.json'
  return { type: 'read', bytes: read.bytes, filename }
}

/** An `http:` or `https:` argument: `publish` follows it, or downloads it. */
export const isPublishUrl = (input: string): boolean => {
  if (!URL.canParse(input)) return false
  const { protocol } = new URL(input)
  return protocol === 'http:' || protocol === 'https:'
}

/**
 * The last segment of the path of `url`, decoded. The hub reads a `.json`
 * extension as JSON, so a URL with no segment gets `openapi`, with no
 * extension: the hub then reads the format from the bytes.
 */
export const toUrlFilename = (url: string): string => {
  const segment = new URL(url).pathname.split('/').pop() ?? ''
  try {
    return decodeURIComponent(segment) || 'openapi'
  } catch {
    return segment || 'openapi'
  }
}

/**
 * Download `url` and take its file name, for `publish <url> --no-refetch`.
 * The caller downloads it before any sign-in, as it reads a file.
 */
export const downloadPublishUrl = async (
  url: string,
  { timeoutMs = DOWNLOAD_TIMEOUT_MS }: { timeoutMs?: number } = {}
): Promise<
  { type: 'read'; bytes: Uint8Array<ArrayBuffer>; filename: string } | ApiPublishFailure
> => {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) {
      await res.body?.cancel()
      return {
        type: 'failed',
        code: 'url-unreadable',
        status: res.status,
        message: `cannot download "${url}": the server answered ${res.status}`
      }
    }
    const bytes = new Uint8Array(await res.arrayBuffer())
    return { type: 'read', bytes, filename: toUrlFilename(url) }
  } catch (err) {
    return {
      type: 'failed',
      code: 'url-unreadable',
      message: `cannot download "${url}": ${errorMessage(err)}`
    }
  }
}

type SendApiUploadArgs = Pick<
  ApiPublishArgs,
  'bytes' | 'filename' | 'api' | 'token' | 'tokenSource' | 'origin' | 'env' | 'timeoutMs'
>

export type ApiUploadSent = {
  type: 'sent'
  uploadId: string
}

/**
 * Send the document to an upload URL of the hub. It publishes nothing:
 * `apiPublishHeadless` does, with the `uploadId`. One upload serves each
 * publish of the same document, so a publish that the hub refuses for its
 * destination is tried again without the bytes.
 */
export const sendApiUpload = async ({
  bytes,
  filename,
  api,
  token,
  tokenSource,
  origin,
  env,
  timeoutMs = PUBLISH_TIMEOUT_MS
}: SendApiUploadArgs): Promise<ApiUploadSent | ApiPublishFailed> => {
  try {
    const stored = await storeSchemaUpload({
      origin,
      token,
      bytes,
      filename,
      signal: AbortSignal.timeout(timeoutMs)
    })

    if (stored.type === 'refused') {
      // A visibility, so that a 404 keeps the hub's message: no API is named yet.
      return await toFailure(stored.response, {
        api,
        visibility: 'private',
        env,
        tokenSource,
        origin
      })
    }

    return { type: 'sent', uploadId: stored.uploadId }
  } catch (err) {
    return {
      type: 'failed',
      code: 'network',
      message: `cannot reach the hub at ${origin}: ${errorMessage(err)}`,
      origin,
      env
    }
  }
}

type ToUploadBodyArgs = Pick<
  ApiPublishArgs,
  'api' | 'visibility' | 'originUrl' | 'originRefetch'
> & { uploadId: string }

/**
 * The publish of an upload, as `toApiPublishUrl` says it for the bytes: with
 * a visibility the hub may create the API, and without one it adds a
 * revision to an API that exists.
 */
export const toUploadPublishBody = ({
  uploadId,
  api,
  visibility,
  originUrl,
  originRefetch
}: ToUploadBodyArgs): PublishSchemaUploadBody => ({
  uploadId,
  owner: api.account,
  slug: api.slug,
  mode: visibility ? 'publish' : 'revision',
  // An unset member is not in the JSON that goes to the hub.
  visibility,
  originUrl,
  // The hub refuses `originRefetch` without an `originUrl`.
  originRefetch: originUrl ? originRefetch : undefined
})

export const apiPublishHeadless = async ({
  bytes,
  filename,
  api,
  visibility,
  uploadId,
  originUrl,
  originRefetch,
  token,
  tokenSource,
  origin,
  env,
  timeoutMs = PUBLISH_TIMEOUT_MS
}: ApiPublishArgs): Promise<ApiPublishResult> => {
  try {
    const signal = AbortSignal.timeout(timeoutMs)
    const res = uploadId
      ? await publishSchemaUpload({
          origin,
          token,
          body: toUploadPublishBody({ uploadId, api, visibility, originUrl, originRefetch }),
          signal
        })
      : await fetch(
          toApiPublishUrl({ api, visibility, originUrl, originRefetch, filename, origin }),
          {
            method: 'POST',
            headers: {
              authorization: `Bearer ${token}`,
              'content-type': 'application/octet-stream'
            },
            body: bytes,
            signal
          }
        )
    if (!res.ok) return await toFailure(res, { api, visibility, env, tokenSource, origin })
    const body: unknown = await res.json().catch(rethrowTimeout)
    return toPublished(body, res.status, { origin, env })
  } catch (err) {
    return {
      type: 'failed',
      code: 'network',
      message: `cannot reach the hub at ${origin}: ${errorMessage(err)}`,
      origin,
      env
    }
  }
}

/** The import waits for the hub to fetch the URL, so it gets the time of a publish. */
const IMPORT_TIMEOUT_MS = 120_000

/**
 * For a URL that another API already has, the import answers with that API
 * and creates nothing. A new API is not checked: the hub may respell its slug.
 */
const toImportOfRequested = (
  result: ApiPublishResult,
  url: string,
  api: Scoped
): ApiPublishResult => {
  if (result.type !== 'published' || result.created) return result
  const requested = `@${api.account}/${api.slug}`
  const answered = `@${result.api.account}/${result.api.slug}`
  if (requested.toLowerCase() === answered.toLowerCase()) return result
  const added = result.deduped ? '' : ` The hub added a new revision to ${answered}.`
  return {
    type: 'failed',
    code: 'conflict',
    message: `${url} already belongs to ${answered}: ${requested} was not created.${added}`,
    origin: result.origin,
    env: result.env
  }
}

/**
 * Create the API `api` from `url` with `POST /v1/apis/import`; the hub
 * fetches the URL before it answers. Needs a token with write:catalog.
 */
export const apiImportHeadless = async ({
  url,
  api,
  visibility,
  token,
  origin,
  env,
  timeoutMs = IMPORT_TIMEOUT_MS
}: {
  url: string
  api: Scoped
  visibility: ApiVisibility
  token: string
  origin: string
  env: HubEnv
  timeoutMs?: number
}): Promise<ApiPublishResult> => {
  try {
    const res = await fetch(`${origin}/v1/apis/import`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      // The hub's `ImportApiRequest`.
      body: JSON.stringify({ url, owner: api.account, slug: api.slug, visibility }),
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) {
      return await toFailure(res, {
        api,
        visibility,
        env,
        tokenSource: 'explicit',
        origin,
        scope: 'write:catalog'
      })
    }
    const body: unknown = await res.json().catch(rethrowTimeout)
    return toImportOfRequested(toPublished(body, res.status, { origin, env }), url, api)
  } catch (err) {
    return {
      type: 'failed',
      code: 'network',
      message: `cannot reach the hub at ${origin}: ${errorMessage(err)}`,
      origin,
      env
    }
  }
}
