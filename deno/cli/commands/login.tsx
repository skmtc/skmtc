/**
 * `skmtc login` — sign in to skmtc-hub.
 *
 * Forms:
 *   - `skmtc login`                browser sign-in (OAuth device grant): prints
 *                                  a link and a code, the user approves the code
 *                                  at `/login/device`, and the CLI stores the
 *                                  token. When a token for the environment is
 *                                  already stored, reports `Logged in as
 *                                  <handle>` instead (the `whoami`).
 *   - `skmtc login --with-token`   reads a personal access token from stdin
 *                                  (the `gh` pattern), for CI.
 *   - `skmtc login --operator`     browser sign-in for `admin:control` alone,
 *                                  for a platform admin. It always starts a
 *                                  new sign-in. The token is stored next to
 *                                  the login, which stays as it is. It has no
 *                                  refresh token and ends after one hour.
 *   - `--env <env>`                production (default), staging or local.
 *   - `--json`                     one JSON object per line: the device code
 *                                  (`{ "type": "device-code", ... }`), then
 *                                  `{ "type": "logged-in", "handle": ... }`.
 *
 * No browser is opened: the recommended install grants `--allow-run=deno,sh`
 * only, so the link is printed. A token is stored only after the hub accepts
 * it, and output never echoes more than its last 4 characters.
 */

import { failWithRecipe, resolveOutputFormat } from '@/lib/strict-mode.ts'
import {
  DEFAULT_HUB_ENV,
  HUB_HOSTS,
  type HubEnv,
  toRejectedStoredLoginMessage,
  toTokenSettingsUrl
} from '@/lib/hub-env.ts'
import {
  isRejectedLogin,
  maskToken,
  type OperatorAuth,
  readHubEnvVariable,
  readOperatorAuth,
  readStoredAuth,
  type StoredAuth,
  toFreshStoredAuth,
  validateHubToken,
  withAuthLock,
  writeOperatorAuth,
  writeStoredAuth
} from '@/lib/hub-token.ts'
import {
  CLI_OPERATOR_SCOPE,
  CLI_SCOPE,
  type DeviceCode,
  formatUserCode,
  pollForTokens,
  requestDeviceCode,
  revokeRefreshToken
} from '@/lib/device-login.ts'
import { toOperatorTokenNotice } from '@/commands/logout.ts'

const USAGE = 'skmtc login [--env production|staging|local] [--with-token | --operator]'
const EXAMPLE = 'echo $SKMTC_HUB_TOKEN | skmtc login --with-token'

type RenderLoginArgs = {
  env: HubEnv | undefined
  withToken: boolean | undefined
  operator?: boolean
  jsonFlag?: boolean
}

type Format = 'text' | 'json'

type LoginResult = {
  type: 'logged-in'
  env: HubEnv
  handle: string
  /** Set while an operator token is stored: it ends at this time (epoch milliseconds). */
  operatorUntil?: number
}

const printLoginResult = (
  result: LoginResult,
  { format, tokenLast4 }: { format: Format; tokenLast4?: string }
): void => {
  if (format === 'json') {
    console.log(JSON.stringify(result))
    return
  }

  const suffix = tokenLast4 ? ` (token ${tokenLast4})` : ''
  const where = result.env === 'production' ? '' : ` on ${result.env}`
  const until = result.operatorUntil
    ? new Date(result.operatorUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : undefined
  const operator = until ? ` with operator access until ${until}` : ''
  console.log(`Logged in as ${result.handle}${where}${operator}${suffix}`)
}

const printDeviceCode = (code: DeviceCode, format: Format): void => {
  const userCode = formatUserCode(code.userCode)

  if (format === 'json') {
    console.log(
      JSON.stringify({
        type: 'device-code',
        verificationUri: code.verificationUri,
        verificationUriComplete: code.verificationUriComplete,
        userCode,
        expiresIn: code.expiresIn
      })
    )
    return
  }

  console.log(`To sign in, open ${code.verificationUriComplete}`)
  console.log(`and check that it shows the code ${userCode}.`)
  console.log('Waiting for approval...')
}

const readStdinToEnd = async (): Promise<string> => {
  return await new Response(Deno.stdin.readable).text()
}

type DeviceLoginArgs = {
  env: HubEnv
  onCode: (code: DeviceCode) => void
  /** The scope to ask for: the everyday scopes, or the operator scope alone. */
  scope?: string
  sleep?: (ms: number) => Promise<void>
}

type DeviceLoginResult = {
  handle: string
  /** Epoch milliseconds. */
  expiresAt: number
}

/**
 * A stored login with no refresh token whose token has expired. Nothing can
 * renew it, so `skmtc login` signs in again instead of reporting it.
 */
export const hasEnded = (stored: StoredAuth, now: () => number = Date.now): boolean =>
  stored.refreshToken === undefined && stored.expiresAt !== undefined && stored.expiresAt <= now()

/**
 * Store `auth`, replacing the stored login. The replaced login's refresh
 * token is revoked, so a copy of the old file cannot keep the sign-in alive.
 * A failed revoke does not stop the login; it is reported on stderr. The
 * operator token in the file stays.
 */
export const replaceStoredAuth = async (auth: StoredAuth): Promise<void> => {
  // Under the lock, so a refresh in another command cannot overwrite the new login.
  const previous = await withAuthLock(() => {
    const current = readStoredAuth()
    writeStoredAuth(auth)
    return Promise.resolve(current)
  })

  if (!previous?.refreshToken || previous.refreshToken === auth.refreshToken) return

  await revokeRefreshToken({ env: previous.env, refreshToken: previous.refreshToken }).catch(() => {
    console.error(
      `Could not revoke the previous sign-in at ${HUB_HOSTS[previous.env].web}. ` +
        'Revoke the Skmtc CLI in Settings > Connected apps.'
    )
  })
}

/**
 * Store `operator` next to the everyday login, which stays as it is: nothing
 * is revoked. A valid operator token that it replaces cannot be revoked, so
 * stderr says until when that one works.
 */
export const storeOperatorAuth = async (operator: OperatorAuth): Promise<void> => {
  // Under the lock, so a refresh in another command cannot write the file without the new entry.
  const previous = await withAuthLock(() => {
    const current = readOperatorAuth()
    writeOperatorAuth(operator)
    return Promise.resolve(current)
  })

  if (previous && previous.token !== operator.token) {
    console.error(toOperatorTokenNotice('The replaced operator token', previous.expiresAt))
  }
}

/**
 * Run the browser sign-in, store the token and return the handle. With the
 * operator scope the token goes into the `operator` entry; any other scope
 * replaces the everyday login.
 */
export const deviceLogin = async ({
  env,
  onCode,
  scope = CLI_SCOPE,
  sleep
}: DeviceLoginArgs): Promise<DeviceLoginResult> => {
  const code = await requestDeviceCode(env, scope)
  onCode(code)

  const tokens = await pollForTokens({ env, code, sleep })
  const handle = await validateHubToken({
    origin: HUB_HOSTS[env].api,
    token: tokens.accessToken
  })

  if (scope === CLI_OPERATOR_SCOPE) {
    await storeOperatorAuth({ env, token: tokens.accessToken, expiresAt: tokens.expiresAt })
  } else {
    await replaceStoredAuth({
      env,
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt
    })
  }

  return { handle, expiresAt: tokens.expiresAt }
}

type CheckedLogin = {
  handle: string
  /** The token the hub accepted: the stored one, or its refresh. */
  token: string
}

/** Refresh the stored login when it has expired, and ask the hub whose it is. */
const checkStoredLogin = async (stored: StoredAuth): Promise<CheckedLogin> => {
  const fresh = await toFreshStoredAuth(stored)
  const handle = await validateHubToken({
    origin: HUB_HOSTS[stored.env].api,
    token: fresh.token
  })
  return { handle, token: fresh.token }
}

const fail = (error: unknown): never => {
  console.error(error instanceof Error ? error.message : String(error))
  Deno.exit(1)
}

export const renderLogin = async ({
  env: envFlag,
  withToken,
  operator,
  jsonFlag
}: RenderLoginArgs): Promise<void> => {
  const format = resolveOutputFormat({ jsonFlag })
  // Without --env, the whoami answers for the stored login's environment.
  const stored = readStoredAuth()
  const storedOperator = readOperatorAuth()
  const env =
    envFlag ?? readHubEnvVariable() ?? stored?.env ?? storedOperator?.env ?? DEFAULT_HUB_ENV
  const origin = HUB_HOSTS[env].api

  if (withToken && operator) {
    return failWithRecipe({
      command: 'login',
      arg: '--with-token with --operator',
      usage: USAGE,
      example: 'skmtc login --operator',
      discover: 'The operator sign-in happens in the browser. Pass one of the two flags.'
    })
  }

  if (withToken) {
    const token = (await readStdinToEnd()).trim()

    if (!token) {
      return failWithRecipe({
        command: 'login',
        arg: '--with-token (stdin was empty)',
        usage: USAGE,
        example: EXAMPLE,
        discover: `Mint a personal access token at ${toTokenSettingsUrl(env)}.`
      })
    }

    try {
      const handle = await validateHubToken({ origin, token })
      await replaceStoredAuth({ env, token })
      printLoginResult({ type: 'logged-in', env, handle }, { format })
      Deno.exit(0)
    } catch (error) {
      fail(error)
    }
  }

  // Already logged in to this environment → report status instead of signing
  // in again. Re-login is `skmtc logout` first. `--operator` always signs in.
  // An operator token alone is no login, so a file with only that signs in,
  // and so does a login that has expired and has no refresh token.
  if (!operator && stored && stored.env === env && !hasEnded(stored)) {
    // The exit is outside a `try`, so only a failed check reaches the `catch`.
    const checked = await checkStoredLogin(stored).catch((error: unknown) => {
      console.error(
        isRejectedLogin(error)
          ? toRejectedStoredLoginMessage(env)
          : `Could not check the stored login: ${error instanceof Error ? error.message : String(error)}`
      )
      return Deno.exit(1)
    })
    const operatorUntil =
      storedOperator?.env === env ? { operatorUntil: storedOperator.expiresAt } : {}
    printLoginResult(
      { type: 'logged-in', env, handle: checked.handle, ...operatorUntil },
      { format, tokenLast4: maskToken(checked.token) }
    )
    Deno.exit(0)
  }

  try {
    const { handle, expiresAt } = await deviceLogin({
      env,
      scope: operator ? CLI_OPERATOR_SCOPE : CLI_SCOPE,
      onCode: code => printDeviceCode(code, format)
    })
    const operatorUntil = operator ? { operatorUntil: expiresAt } : {}
    printLoginResult({ type: 'logged-in', env, handle, ...operatorUntil }, { format })
    Deno.exit(0)
  } catch (error) {
    fail(error)
  }
}
