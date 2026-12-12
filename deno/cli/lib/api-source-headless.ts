/**
 * Headless `api source` — the URL a hub API follows.
 *
 * `api publish <url>` calls `POST /v1/apis/{account}/{api}/sources`. The hub
 * fetches the URL before it answers and makes it the API's only live source.
 * `api source` with no URL reads `GET /v1/apis/{account}/{api}` and picks the
 * live source from its `sources`. `apiVisibilitySetHeadless` changes the
 * API's visibility with `PATCH /v1/apis/{account}/{api}`.
 */

import * as v from 'valibot'
import { type HubEnv, toLoginCommand } from '@/lib/hub-env.ts'
import { toScopedPath } from '@/lib/scoped-name.ts'
import {
  API_VISIBILITIES,
  type ApiErrorDetail,
  type ApiVisibility,
  errorMessage,
  readApiError,
  rethrowTimeout,
  toSentence
} from '@/lib/api-publish-headless.ts'

type Scoped = { account: string; slug: string }

export type ApiSourceFailureCode =
  | 'bad-request'
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'unprocessable'
  | 'not-live'
  | 'network'
  | 'hub-error'

export type ApiSourceFailure = {
  type: 'failed'
  code: ApiSourceFailureCode
  status?: number
  message: string
  requestId?: string
  details?: ApiErrorDetail[]
}

/** The result of a fetch of the source, from the hub's `ApiSource`. */
export type ApiSourceLastStatus = 'updated' | 'unchanged' | 'error'

/** The URL the API follows, and the result of its last fetch. */
export type LiveSource = {
  url: string
  lastCheckedAt: string | null
  lastStatus: ApiSourceLastStatus | null
  lastError: string | null
}

/**
 * `set` waits for the hub to fetch the URL before it answers, so it gets the
 * time of a publish.
 */
const SET_TIMEOUT_MS = 120_000

const READ_TIMEOUT_MS = 20_000

const STATUS_CODES: Record<number, ApiSourceFailureCode> = {
  400: 'bad-request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not-found',
  422: 'unprocessable'
}

export const toApiUrl = ({ api, origin }: { api: Scoped; origin: string }): string =>
  `${origin}/v1/apis/${toScopedPath(api)}`

export const toApiSourcesUrl = ({ api, origin }: { api: Scoped; origin: string }): string =>
  `${toApiUrl({ api, origin })}/sources`

/** What the token needs, by route. */
type Access = {
  scope: 'write:catalog' | 'read:catalog'
  relation: 'owner' | 'writer' | 'reader'
}

const WRITE_ACCESS: Access = { scope: 'write:catalog', relation: 'writer' }
const READ_ACCESS: Access = { scope: 'read:catalog', relation: 'reader' }
/** The hub documents `updateApi` as owner-only. */
const OWNER_ACCESS: Access = { scope: 'write:catalog', relation: 'owner' }

/** What to do next, for the failures the caller can fix. */
const toHint = (
  code: ApiSourceFailureCode,
  { api, env, access, tokenSent }: { api: Scoped; env: HubEnv; access: Access; tokenSent: boolean }
): string | undefined => {
  switch (code) {
    case 'unauthorized':
      return tokenSent
        ? `Sign in again with \`${toLoginCommand(env)}\`, or pass a valid --token.`
        : `Sign in with \`${toLoginCommand(env)}\`, set $SKMTC_HUB_TOKEN, or pass --token.`
    case 'forbidden':
      return `The token needs the ${access.scope} scope and ${access.relation} access to @${api.account}.`
    default:
      return undefined
  }
}

const toFailure = async (
  res: Response,
  { api, env, access, tokenSent }: { api: Scoped; env: HubEnv; access: Access; tokenSent: boolean }
): Promise<ApiSourceFailure> => {
  const code = STATUS_CODES[res.status] ?? 'hub-error'
  const apiError = await readApiError(res)
  const lead =
    code === 'not-found'
      ? `API @${api.account}/${api.slug} not found, or you cannot see it.`
      : (apiError.message ?? `the hub answered ${res.status}`)
  const hint = toHint(code, { api, env, access, tokenSent })
  return {
    type: 'failed',
    code,
    status: res.status,
    message: hint ? `${toSentence(lead)} ${hint}` : lead,
    requestId: apiError.requestId,
    details: apiError.details
  }
}

const networkFailure = (origin: string, err: unknown): ApiSourceFailure => ({
  type: 'failed',
  code: 'network',
  message: `cannot reach the hub at ${origin}: ${errorMessage(err)}`
})

/** An optional field of a generated hub model: absent, `null` or the value. */
const optional = <T extends v.GenericSchema>(schema: T) => v.nullish(schema, null)

/** The fields of the hub's `ApiSource` that the CLI reads. */
const apiSourceSchema = v.object({
  url: optional(v.string()),
  isPrimary: v.boolean(),
  refetchEnabled: v.boolean(),
  lastCheckedAt: optional(v.string()),
  lastStatus: optional(v.picklist(['updated', 'unchanged', 'error'])),
  lastError: optional(v.string())
})

const apiSchema = v.object({
  sources: v.array(apiSourceSchema),
  visibility: optional(v.picklist(API_VISIBILITIES))
})

type ApiSource = v.InferOutput<typeof apiSourceSchema>

const toLiveSource = ({
  url,
  lastCheckedAt,
  lastStatus,
  lastError
}: ApiSource & { url: string }) => ({
  url,
  lastCheckedAt,
  lastStatus,
  lastError
})

/** The live source: primary, refetched and with a URL, the rule of the hub. */
export const findLiveSource = (sources: ApiSource[]): LiveSource | null => {
  const live = sources.find(
    (source): source is ApiSource & { url: string } =>
      source.isPrimary && source.refetchEnabled && typeof source.url === 'string'
  )
  return live ? toLiveSource(live) : null
}

// --- set --------------------------------------------------------------------

export type ApiSourceSetHeadlessResult = { type: 'set'; source: LiveSource } | ApiSourceFailure

type ApiSourceSetArgs = {
  api: Scoped
  url: string
  token: string
  origin: string
  env: HubEnv
  timeoutMs?: number
}

/** The first issue of a failed parse, as `path: message`. */
const toIssueText = (issues: [v.BaseIssue<unknown>, ...v.BaseIssue<unknown>[]]): string => {
  const [issue] = issues
  const path = v.getDotPath(issue)
  return path ? `${path}: ${issue.message}` : issue.message
}

const toSet = (body: unknown, status: number, api: Scoped): ApiSourceSetHeadlessResult => {
  const parsed = v.safeParse(apiSourceSchema, body)
  if (!parsed.success) {
    return {
      type: 'failed',
      code: 'hub-error',
      status,
      message: `the hub answered, but the CLI could not read its answer (${toIssueText(parsed.issues)})`
    }
  }
  const live = findLiveSource([parsed.output])
  if (live === null) {
    return {
      type: 'failed',
      code: 'not-live',
      status,
      message:
        `The hub added the source to @${api.account}/${api.slug}, but did not make it the live source. ` +
        'This hub does not replace an earlier live source yet.'
    }
  }
  return { type: 'set', source: live }
}

export const apiSourceSetHeadless = async ({
  api,
  url,
  token,
  origin,
  env,
  timeoutMs = SET_TIMEOUT_MS
}: ApiSourceSetArgs): Promise<ApiSourceSetHeadlessResult> => {
  try {
    const res = await fetch(toApiSourcesUrl({ api, origin }), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      // The hub's `AddApiSourceRequest`.
      body: JSON.stringify({ url, refetchEnabled: true }),
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) return await toFailure(res, { api, env, access: WRITE_ACCESS, tokenSent: true })
    const body: unknown = await res.json().catch(rethrowTimeout)
    return toSet(body, res.status, api)
  } catch (err) {
    return networkFailure(origin, err)
  }
}

// --- visibility -------------------------------------------------------------

export type ApiVisibilitySetHeadlessResult = { type: 'updated' } | ApiSourceFailure

/** Change the visibility of `api` with `PATCH /v1/apis/{account}/{api}`. */
export const apiVisibilitySetHeadless = async ({
  api,
  visibility,
  token,
  origin,
  env,
  timeoutMs = READ_TIMEOUT_MS
}: {
  api: Scoped
  visibility: ApiVisibility
  token: string
  origin: string
  env: HubEnv
  timeoutMs?: number
}): Promise<ApiVisibilitySetHeadlessResult> => {
  try {
    const res = await fetch(toApiUrl({ api, origin }), {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      // The hub's `UpdateApiRequest`.
      body: JSON.stringify({ visibility }),
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) return await toFailure(res, { api, env, access: OWNER_ACCESS, tokenSent: true })
    await res.body?.cancel()
    return { type: 'updated' }
  } catch (err) {
    return networkFailure(origin, err)
  }
}

// --- read -------------------------------------------------------------------

/**
 * `source` is `null` when the API has no live source. `visibility` is `null`
 * when the hub's answer has none.
 */
export type ApiSourceHeadlessResult =
  | { type: 'source'; source: LiveSource | null; visibility: ApiVisibility | null }
  | ApiSourceFailure

type ApiSourceArgs = {
  api: Scoped
  /** Unset: the request has no token, and the hub answers 401 (skmtc-hub#4277). */
  token: string | undefined
  origin: string
  env: HubEnv
  timeoutMs?: number
}

const toSource = (body: unknown, status: number): ApiSourceHeadlessResult => {
  const parsed = v.safeParse(apiSchema, body)
  if (!parsed.success) {
    return {
      type: 'failed',
      code: 'hub-error',
      status,
      message: `the hub answered, but the CLI could not read its answer (${toIssueText(parsed.issues)})`
    }
  }
  return {
    type: 'source',
    source: findLiveSource(parsed.output.sources),
    visibility: parsed.output.visibility
  }
}

export const apiSourceHeadless = async ({
  api,
  token,
  origin,
  env,
  timeoutMs = READ_TIMEOUT_MS
}: ApiSourceArgs): Promise<ApiSourceHeadlessResult> => {
  try {
    const res = await fetch(toApiUrl({ api, origin }), {
      headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok)
      return await toFailure(res, {
        api,
        env,
        access: READ_ACCESS,
        tokenSent: token !== undefined
      })
    const body: unknown = await res.json().catch(rethrowTimeout)
    return toSource(body, res.status)
  } catch (err) {
    return networkFailure(origin, err)
  }
}
