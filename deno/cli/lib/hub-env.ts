/**
 * The skmtc-hub environments the CLI can sign in to and talk to. `--env`
 * (then `$SKMTC_ENV`) picks one; production is the default.
 *
 * `web` is the site origin, which also serves sign-in under `/api/auth`.
 * `local` is the `skmtc.co.uk` tunnel: identity refuses sign-in from any
 * other local origin.
 */

export const HUB_ENVS = ['production', 'staging', 'local'] as const

export type HubEnv = (typeof HUB_ENVS)[number]

export const DEFAULT_HUB_ENV: HubEnv = 'production'

export type HubHosts = {
  /** The API base URL. */
  api: string
  /** The site origin. */
  web: string
  /**
   * The domain whose account subdomains are the stack servers,
   * `https://{account}.{domain}/{server}`, in the environments that have one.
   */
  stackDomain?: string
}

export const HUB_HOSTS: Record<HubEnv, HubHosts> = {
  production: {
    api: 'https://api.skmtc.dev',
    web: 'https://skmtc.dev',
    stackDomain: 'skmtc.app'
  },
  staging: { api: 'https://api.skmtc.net', web: 'https://skmtc.net' },
  local: { api: 'https://api.skmtc.co.uk', web: 'https://skmtc.co.uk' }
}

/** The environment whose API is `api`, for an `auth.json` written before `--env`. */
export const toHubEnvFromApi = (api: string): HubEnv | undefined =>
  HUB_ENVS.find(env => HUB_HOSTS[env].api === api.replace(/\/+$/, ''))

/**
 * One lowercase DNS label, which every account handle of skmtc-hub is. Not
 * the 32 characters of an org handle: a user's handle is their GitHub login,
 * up to 39 characters, so this takes any label (63 at most).
 */
const ACCOUNT_LABEL = /^[a-z0-9][a-z0-9-]{0,62}$/

/** Whether `url` is `https://{account}.{domain}` on the default port. */
const isStackServerOrigin = (url: URL, domain: string | undefined): boolean => {
  if (domain === undefined || url.protocol !== 'https:' || url.port !== '') return false
  const suffix = `.${domain}`
  return url.hostname.endsWith(suffix) &&
    ACCOUNT_LABEL.test(url.hostname.slice(0, -suffix.length))
}

/**
 * The environment a stack server URL belongs to: its origin is exactly the
 * API of that environment, or one account subdomain of its stack server
 * domain. Every hub origin is `https` on the default port, so another
 * scheme, another port, a deeper subdomain or a host that only ends with the
 * same text matches none. A URL with a user name or password matches none
 * either.
 */
export const toHubEnvFromServerUrl = (url: URL): HubEnv | undefined =>
  url.username || url.password
    ? undefined
    : HUB_ENVS.find(env =>
      url.origin === HUB_HOSTS[env].api || isStackServerOrigin(url, HUB_HOSTS[env].stackDomain)
    )

/** Where a user mints a personal access token. */
export const toTokenSettingsUrl = (env: HubEnv): string => `${HUB_HOSTS[env].web}/settings/tokens`

/** The `skmtc login` command that signs in to `env`. */
export const toLoginCommand = (env: HubEnv): string =>
  env === DEFAULT_HUB_ENV ? 'skmtc login' : `skmtc login --env ${env}`

/** The message when the hub refuses the token stored for `env`. */
export const toRejectedStoredLoginMessage = (env: HubEnv): string =>
  'A token is stored in ~/.skmtc/auth.json but the hub rejected it. ' +
  `Run \`skmtc logout\`, then \`${toLoginCommand(env)}\` again.`

/** The recipe hint for a hub command that has no token for `env`. */
export const toMissingTokenHint = (env: HubEnv): string =>
  `Run \`${toLoginCommand(env)}\`, set $SKMTC_HUB_TOKEN, or pass --token. ` +
  `Mint a PAT at ${toTokenSettingsUrl(env)}.`
