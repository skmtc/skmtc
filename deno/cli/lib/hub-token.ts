/**
 * skmtc-hub credential resolution and storage.
 *
 * A hub credential is an OAuth token from `skmtc login`'s browser sign-in,
 * or a personal access token (PAT). One resolution order applies
 * everywhere a token is needed:
 *
 *   1. `--token` flag         (explicit beats ambient)
 *   2. `$SKMTC_HUB_TOKEN`     (env beats file so CI can override a
 *                              developer login)
 *   3. `~/.skmtc/auth.json`   (written by `skmtc login`)
 *
 * The stored file is `{ "env": "<hub env>", "token": "..." }`, plus
 * `refreshToken` and `expiresAt` for an OAuth token, mode 0600. A stored
 * OAuth token that has expired is refreshed before it is used.
 *
 * `skmtc login --operator` adds `"operator": { "env", "token", "expiresAt" }`
 * next to that login. The top level is always the everyday login, which every
 * command uses. No command sends the operator token: skmtc-hub's operator
 * scripts read it from the file. A file can hold the operator entry alone.
 */

import * as v from 'valibot'
import { join } from '@std/path/join'
import { dirname } from '@std/path/dirname'
import { readEnv, readHomeDirectory } from '@/lib/env.ts'
import {
  DEFAULT_HUB_ENV,
  HUB_ENVS,
  HUB_HOSTS,
  type HubEnv,
  toHubEnvFromApi,
  toLoginCommand,
  toRejectedStoredLoginMessage,
  toTokenSettingsUrl
} from '@/lib/hub-env.ts'
import { CLI_OPERATOR_SCOPE, DeviceLoginError, refreshTokens } from '@/lib/device-login.ts'

export type StoredAuth = {
  /** The hub environment the token belongs to. */
  env: HubEnv
  token: string
  /** Set for an OAuth token from the browser sign-in. */
  refreshToken?: string
  /** Epoch milliseconds; set for an OAuth token. */
  expiresAt?: number
}

/**
 * The token of `skmtc login --operator`: `admin:control` alone, no refresh
 * token, so it ends at `expiresAt`.
 */
export type OperatorAuth = {
  /** The hub environment the token belongs to. */
  env: HubEnv
  token: string
  /** Epoch milliseconds. */
  expiresAt: number
}

/** What `~/.skmtc/auth.json` holds: the everyday login, the operator token, or both. */
type AuthFile = {
  login: StoredAuth | null
  operator: OperatorAuth | null
}

/** Refresh a stored OAuth token this long before it expires. */
const REFRESH_MARGIN_MS = 60_000

/**
 * `$SKMTC_ENV`. Fails when the retired `$SKMTC_API_ORIGIN` is set, so the
 * old variable is never silently ignored.
 */
export const readHubEnvVariable = (): HubEnv | undefined => {
  readEnv('SKMTC_API_ORIGIN')
  return readEnv('SKMTC_ENV')
}

/** Resolve the hub environment: `--env` flag → `$SKMTC_ENV` → production. */
export const resolveHubEnv = (envFlag?: HubEnv): HubEnv =>
  envFlag ?? readHubEnvVariable() ?? DEFAULT_HUB_ENV

export const toAuthFilePath = (): string => {
  const home = readHomeDirectory()

  if (!home) {
    throw new Error('Neither HOME nor USERPROFILE env var is set')
  }

  return join(home, '.skmtc', 'auth.json')
}

const storedAuthSchema = v.object({
  env: v.picklist(HUB_ENVS),
  token: v.pipe(v.string(), v.minLength(1)),
  refreshToken: v.optional(v.string()),
  expiresAt: v.optional(v.number())
})

/** The shape written before `--env`: the API base URL as `host`, a PAT as `token`. */
const legacyStoredAuthSchema = v.object({
  host: v.string(),
  token: v.pipe(v.string(), v.minLength(1))
})

const operatorAuthSchema = v.object({
  env: v.picklist(HUB_ENVS),
  token: v.pipe(v.string(), v.minLength(1)),
  expiresAt: v.number()
})

/** The `operator` entry of the file; the everyday login is read on its own. */
const operatorEntrySchema = v.object({ operator: operatorAuthSchema })

const toStoredAuth = (value: unknown): StoredAuth | null => {
  const current = v.safeParse(storedAuthSchema, value)
  if (current.success) return current.output

  const legacy = v.safeParse(legacyStoredAuthSchema, value)
  if (!legacy.success) return null

  const env = toHubEnvFromApi(legacy.output.host)
  return env ? { env, token: legacy.output.token } : null
}

const claimsSchema = v.object({ scope: v.optional(v.string()) })

/**
 * The `scope` claim of a JWT access token, read without a check of the
 * signature: the hub checks the token. `null` for a token that is no JWT,
 * such as a PAT.
 */
const toTokenScope = (token: string): string | null => {
  const payload = token.split('.')[1]
  if (!payload) return null

  try {
    const json = atob(payload.replaceAll('-', '+').replaceAll('_', '/'))
    const claims = v.safeParse(claimsSchema, JSON.parse(json))
    return claims.success ? (claims.output.scope ?? null) : null
  } catch {
    return null
  }
}

/**
 * A top-level login whose token holds the operator scope alone is an operator
 * token that a CLI before the `operator` entry stored there. It is no
 * everyday login. The token's own claim decides this, not the shape of the
 * entry: a browser sign-in can come without a refresh token.
 */
const toTopLevelOperator = (login: StoredAuth | null): OperatorAuth | null =>
  login && login.expiresAt !== undefined && toTokenScope(login.token) === CLI_OPERATOR_SCOPE
    ? { env: login.env, token: login.token, expiresAt: login.expiresAt }
    : null

const NO_AUTH: AuthFile = { login: null, operator: null }

const toAuthFile = (value: unknown): AuthFile => {
  const topLevel = toStoredAuth(value)
  const entry = v.safeParse(operatorEntrySchema, value)
  const topLevelOperator = toTopLevelOperator(topLevel)

  return {
    login: topLevelOperator ? null : topLevel,
    operator: entry.success ? entry.output.operator : topLevelOperator
  }
}

/**
 * Read `~/.skmtc/auth.json`. A file that is missing, unparseable, or not the
 * expected shape holds nothing — a broken file behaves like "not logged in"
 * rather than crashing every command. A broken `operator` entry does not
 * hide the everyday login.
 */
const readAuthFile = (): AuthFile => {
  try {
    return toAuthFile(JSON.parse(Deno.readTextFileSync(toAuthFilePath())))
  } catch {
    return NO_AUTH
  }
}

/** The everyday login of `~/.skmtc/auth.json`, or `null` when there is none. */
export const readStoredAuth = (): StoredAuth | null => readAuthFile().login

/**
 * The operator token of `~/.skmtc/auth.json`, while it is still valid.
 * `null` when there is none or its hour is over: nothing can renew it.
 */
export const readOperatorAuth = (now: () => number = Date.now): OperatorAuth | null => {
  const { operator } = readAuthFile()
  return operator && operator.expiresAt > now() ? operator : null
}

/**
 * Write `~/.skmtc/auth.json` with mode 0600, creating `~/.skmtc` if
 * missing. Returns the file path. The file is written to a temporary file
 * and renamed over the old one, so a reader never sees half a file and a
 * read-only `auth.json` is still replaced. The explicit `chmod` covers a
 * umask that loosens the `mode` option.
 */
const writeAuthFile = ({ login, operator }: AuthFile): string => {
  const filePath = toAuthFilePath()
  const tempPath = `${filePath}.${Deno.pid}.tmp`
  const contents = { ...login, ...(operator ? { operator } : {}) }

  Deno.mkdirSync(dirname(filePath), { recursive: true })
  Deno.writeTextFileSync(tempPath, `${JSON.stringify(contents, null, 2)}\n`, {
    mode: 0o600
  })
  Deno.chmodSync(tempPath, 0o600)
  Deno.renameSync(tempPath, filePath)

  return filePath
}

/**
 * Store `auth` as the everyday login. Returns the file path. The operator
 * token in the file stays while it is valid, and is dropped after its hour.
 */
export const writeStoredAuth = (auth: StoredAuth): string =>
  writeAuthFile({ login: auth, operator: readOperatorAuth() })

/** Store `operator` next to the everyday login, which stays as it is. */
export const writeOperatorAuth = (operator: OperatorAuth): string =>
  writeAuthFile({ login: readStoredAuth(), operator })

/**
 * A lock older than this belongs to a process that died, and is taken over.
 * It must stay above the identity request timeout in `device-login.ts`, so a
 * live refresh never loses its lock.
 */
const LOCK_STALE_MS = 30_000
/** How long to wait for another process to finish its refresh. */
const LOCK_WAIT_MS = 10_000
const LOCK_RETRY_MS = 100

const defaultSleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

const toLockAge = (lockPath: string): number => {
  try {
    return Date.now() - (Deno.statSync(lockPath).mtime?.getTime() ?? 0)
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return 0
    throw error
  }
}

const removeIfPresent = (path: string): void => {
  try {
    Deno.removeSync(path)
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error
  }
}

/**
 * Run `fn` while holding `~/.skmtc/auth.json.lock`. A refresh token is good
 * for one use: identity treats a second use as theft and revokes the whole
 * sign-in. So only one process refreshes at a time.
 */
export const withAuthLock = async <T>(
  fn: () => Promise<T>,
  sleep: (ms: number) => Promise<void> = defaultSleep
): Promise<T> => {
  const lockPath = `${toAuthFilePath()}.lock`
  Deno.mkdirSync(dirname(lockPath), { recursive: true })

  const acquire = async (waited: number): Promise<void> => {
    try {
      Deno.writeTextFileSync(lockPath, String(Deno.pid), { createNew: true })
      return
    } catch (error) {
      if (!(error instanceof Deno.errors.AlreadyExists)) throw error
    }

    if (toLockAge(lockPath) > LOCK_STALE_MS) {
      removeIfPresent(lockPath)
      return acquire(waited)
    }

    if (waited >= LOCK_WAIT_MS) {
      throw new DeviceLoginError(
        'auth_locked',
        'Another skmtc command is refreshing the sign-in. Try again in a moment.'
      )
    }

    await sleep(LOCK_RETRY_MS)
    return acquire(waited + LOCK_RETRY_MS)
  }

  await acquire(0)

  try {
    return await fn()
  } finally {
    removeIfPresent(lockPath)
  }
}

/** Delete the stored file: the everyday login and the operator token. Returns whether a file was removed. */
export const deleteStoredAuth = (): boolean => {
  try {
    Deno.removeSync(toAuthFilePath())
    return true
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      return false
    }
    throw error
  }
}

const needsRefresh = (stored: StoredAuth, now: () => number): boolean =>
  stored.refreshToken !== undefined &&
  stored.expiresAt !== undefined &&
  stored.expiresAt - REFRESH_MARGIN_MS <= now()

/**
 * The stored token, refreshed first when it is an OAuth token that has
 * expired or is about to. The refresh holds the auth lock and reads the
 * file again first, so a token another process has just refreshed is used,
 * not refreshed a second time. Every failed refresh throws
 * `DeviceLoginError`.
 */
export const toFreshStoredAuth = async (
  stored: StoredAuth,
  now: () => number = Date.now
): Promise<StoredAuth> => {
  if (!needsRefresh(stored, now)) return stored

  return await withAuthLock(async () => {
    const current = readStoredAuth()

    if (!current || current.env !== stored.env) {
      throw new DeviceLoginError(
        'login_changed',
        'The stored login changed while this command ran. Run the command again.'
      )
    }

    if (!current.refreshToken || !needsRefresh(current, now)) return current

    const tokens = await refreshTokens({
      env: current.env,
      refreshToken: current.refreshToken,
      now
    })
    const refreshed: StoredAuth = {
      env: current.env,
      token: tokens.accessToken,
      // A server may keep the refresh token and send none back (RFC 6749, 6).
      refreshToken: tokens.refreshToken ?? current.refreshToken,
      expiresAt: tokens.expiresAt
    }
    writeStoredAuth(refreshed)

    return refreshed
  })
}

type ResolveHubAuthArgs = {
  tokenFlag?: string
  /** `--env` flag — the hub environment. */
  envFlag?: HubEnv
}

/** `--token`, `$SKMTC_HUB_TOKEN` or the `skmtc login` store. */
export type HubTokenSource = 'flag' | 'env' | 'stored'

/** The hub a command talks to, and where its token comes from. */
export type HubTarget = {
  env: HubEnv
  /** The environment's API base URL. */
  origin: string
  /** `undefined`: no token for `env`. */
  tokenSource: HubTokenSource | undefined
}

export type ResolvedHubAuth = HubTarget & {
  token: string | undefined
}

type HubCredential = {
  env: HubEnv
  explicit?: { token: string; tokenSource: 'flag' | 'env' }
  stored?: StoredAuth
}

/**
 * Pick the token and the hub environment together so they stay coherent.
 * The token follows the standard precedence (flag → env → stored file). The
 * environment is `--env` → `$SKMTC_ENV` → the stored file's `env` (when no
 * flag or env var supplies the token) → production. So after
 * `skmtc login --env local`, later commands talk to local without `--env`.
 */
const toHubCredential = ({ tokenFlag, envFlag }: ResolveHubAuthArgs): HubCredential => {
  const flagToken = tokenFlag?.trim()
  const envToken = readEnv('SKMTC_HUB_TOKEN')
  const explicitEnv = envFlag ?? readHubEnvVariable()

  if (flagToken) {
    return {
      env: explicitEnv ?? DEFAULT_HUB_ENV,
      explicit: { token: flagToken, tokenSource: 'flag' }
    }
  }
  if (envToken) {
    return {
      env: explicitEnv ?? DEFAULT_HUB_ENV,
      explicit: { token: envToken, tokenSource: 'env' }
    }
  }

  const stored = readStoredAuth()
  const env = explicitEnv ?? stored?.env ?? DEFAULT_HUB_ENV

  // A stored token belongs to one environment and is never sent to another.
  return stored && stored.env === env ? { env, stored } : { env }
}

const toHubTarget = (credential: HubCredential): HubTarget => ({
  env: credential.env,
  origin: HUB_HOSTS[credential.env].api,
  tokenSource: credential.explicit?.tokenSource ?? (credential.stored ? 'stored' : undefined)
})

/**
 * The hub `resolveHubAuth` would pick, without refreshing a stored token or
 * making any request.
 */
export const resolveHubTarget = (args: ResolveHubAuthArgs = {}): HubTarget =>
  toHubTarget(toHubCredential(args))

/**
 * Resolve the token and the hub environment (see `toHubCredential`). A
 * stored OAuth token that has expired is refreshed first.
 */
export const resolveHubAuth = async (args: ResolveHubAuthArgs = {}): Promise<ResolvedHubAuth> => {
  const credential = toHubCredential(args)
  const target = toHubTarget(credential)

  if (credential.explicit) return { ...target, token: credential.explicit.token }
  if (!credential.stored) return { ...target, token: undefined }

  const fresh = await toFreshStoredAuth(credential.stored)

  return { ...target, token: fresh.token }
}

/** Last-4 display form — never echo more of a token than this. */
export const maskToken = (token: string): string => `…${token.slice(-4)}`

/** The hub refused the token itself (401 or 403), as opposed to failing to answer. */
export class HubTokenRejectedError extends Error {
  readonly status: number

  constructor(status: number, detail: string) {
    super(`token validation failed (${status}): ${detail}`)
    this.name = 'HubTokenRejectedError'
    this.status = status
  }
}

/**
 * Whether the hub refused the stored login itself. Only then is a logout the
 * fix: after a network error or a 5xx the stored sign-in is still good, and a
 * retry works.
 */
export const isRejectedLogin = (error: unknown): boolean =>
  error instanceof HubTokenRejectedError ||
  (error instanceof DeviceLoginError && error.code === 'invalid_grant')

/** How the user names each token source. */
export const TOKEN_SOURCE_LABELS: Record<HubTokenSource, string> = {
  flag: '--token',
  env: '$SKMTC_HUB_TOKEN',
  stored: 'skmtc login (~/.skmtc/auth.json)'
}

/** What to do when the hub refuses (401 or 403) a token from `tokenSource`. */
export const toRejectedTokenMessage = (env: HubEnv, tokenSource: HubTokenSource): string => {
  switch (tokenSource) {
    case 'stored':
      return toRejectedStoredLoginMessage(env)
    case 'flag':
      return (
        'The hub rejected the token from --token. Pass a valid token ' +
        `(mint a PAT at ${toTokenSettingsUrl(env)}), or drop --token and run \`${toLoginCommand(env)}\`.`
      )
    case 'env':
      return (
        'The hub rejected the token from $SKMTC_HUB_TOKEN. Set a valid token ' +
        `(mint a PAT at ${toTokenSettingsUrl(env)}), or unset it and run \`${toLoginCommand(env)}\`.`
      )
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/**
 * Validate a token against the hub and return the account handle. Uses
 * `GET /v1/user`, which the hub allows for ANY authenticated token
 * regardless of scopes (the self-introspection carve-out) — so this
 * works for least-privilege tokens too.
 */
export const validateHubToken = async ({
  origin,
  token
}: {
  origin: string
  token: string
}): Promise<string> => {
  const response = await fetch(`${origin}/v1/user`, {
    method: 'GET',
    headers: { authorization: `Bearer ${token}` }
  })

  if (!response.ok) {
    const text = await response.text()
    if (response.status === 401 || response.status === 403) {
      throw new HubTokenRejectedError(response.status, text.slice(0, 200))
    }
    throw new Error(`token validation failed (${response.status}): ${text.slice(0, 200)}`)
  }

  const payload: unknown = await response.json()

  if (!isObject(payload)) {
    throw new Error('hub returned non-object identity payload')
  }

  const handle = payload['handle']

  if (typeof handle !== 'string' || handle.length === 0) {
    throw new Error('hub identity payload missing `handle`')
  }

  return handle
}
