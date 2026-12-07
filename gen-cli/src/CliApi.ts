import type { GenerateContextType, OasSecurityScheme, OasServer } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { match, P } from 'ts-pattern'
import { CliWords } from './CliWords.ts'
import { OpenApiDocument } from './OpenApiDocument.ts'
import type { AuthOverride, Scope } from './enrichments.ts'
import { API_FILE, LIB_REQUEST } from './paths.ts'
import type { ProgramSettings } from './ProgramSettings.ts'

/** One way to authenticate (spec R28), as the request base file reads it. */
type CliAuthShape =
  | { type: 'bearer'; env: string }
  | { type: 'basic'; usernameEnv: string; passwordEnv: string }
  | { type: 'apiKey'; in: 'header' | 'query' | 'cookie'; name: string; env: string }

/** One context parameter (spec R8), as the request base file reads it. */
type CliContextShape = {
  wire: string
  option: string
  attribute: string
  env: string
}

/** The `api` object: what every command needs to know about the API. Mirrors `CliApi` in the request base file. */
type CliApiShape = {
  baseUrl: string
  envPrefix: string
  auth: Record<string, CliAuthShape>
  context: CliContextShape[]
  scopes: CliScopeShape[]
}

/** One scope parameter (spec R8a), as the request base file reads it. */
type CliScopeShape = {
  wire: string
  id: string
  scopes: Scope[]
}

/** Arguments for {@link CliAuthEntry}. */
type CliAuthEntryArgs = {
  /** The scheme's name under `components.securitySchemes`. */
  name: string
  scheme: OasSecurityScheme
  envPrefix: string
  /** Whether the document has more than one `apiKey` scheme, so each needs its own variable. */
  manyApiKeys: boolean
  /** The `auth` enrichment for this scheme. `{}` when there is none. */
  override: AuthOverride | undefined
}

/**
 * One security scheme and its environment variables (spec R28). A bearer
 * token, OAuth 2 and OpenID Connect read `<PREFIX>_TOKEN`. Basic reads
 * `<PREFIX>_USERNAME` and `<PREFIX>_PASSWORD`. An API key reads
 * `<PREFIX>_API_KEY`, or `<PREFIX>_<SCHEME>` when there are several. The
 * `auth` enrichment names a variable in place of its default.
 */
class CliAuthEntry {
  auth: CliAuthShape | undefined

  constructor({ name, scheme, envPrefix, manyApiKeys, override = {} }: CliAuthEntryArgs) {
    const token = override.env ?? `${envPrefix}_TOKEN`

    this.auth = match(scheme)
      .returnType<CliAuthShape | undefined>()
      .with({ type: 'http', scheme: P.when((value) => value.toLowerCase() === 'bearer') }, () => ({
        type: 'bearer',
        env: token,
      }))
      .with({ type: 'http', scheme: P.when((value) => value.toLowerCase() === 'basic') }, () => ({
        type: 'basic',
        usernameEnv: override.usernameEnv ?? `${envPrefix}_USERNAME`,
        passwordEnv: override.passwordEnv ?? `${envPrefix}_PASSWORD`,
      }))
      .with({ type: P.union('oauth2', 'openIdConnect') }, () => ({ type: 'bearer', env: token }))
      .with({ type: 'apiKey' }, ({ name: keyName, location }) => ({
        type: 'apiKey',
        in: location,
        name: keyName,
        env: override.env ??
          (manyApiKeys ? `${envPrefix}_${new CliWords({ text: name }).constant}` : `${envPrefix}_API_KEY`),
      }))
      // Other HTTP schemes, such as digest, have no way in from the environment.
      .otherwise(() => undefined)
  }
}

/** Arguments for {@link ServerUrl}. */
type ServerUrlArgs = {
  /** The document's servers. */
  servers: readonly OasServer[]
}

/** The base URL (spec R26): the first server's URL, with the default of each of its variables. `''` with no server. */
class ServerUrl {
  url: string

  constructor({ servers }: ServerUrlArgs) {
    this.url = servers.slice(0, 1).map((server) =>
      Object.entries(server.variables).reduce(
        (url, [name, variable]) => url.replaceAll(`{${name}}`, variable.default),
        server.url,
      )
    ).join('')
  }
}

/** Arguments for {@link CliApi}. */
type CliApiArgs = {
  context: GenerateContextType
  settings: ProgramSettings
}

/**
 * `api` in `@/cli/api.generated.ts`: the base URL from `servers[0]` with the
 * defaults of its variables (spec R26), the environment prefix (R27), every
 * security scheme (R28) and the context parameters (R8). The program creates
 * it once. Each command imports it by name.
 */
export class CliApi extends TsSnippet {
  data: CliApiShape

  constructor({ context, settings }: CliApiArgs) {
    super({ context })

    const document = new OpenApiDocument({ context }).value
    const schemes = Object.entries(document.components.securitySchemes).map((
      [name, scheme],
    ) => [name, scheme.resolve()] as const)
    const manyApiKeys = schemes.filter(([, scheme]) => scheme.type === 'apiKey').length > 1

    this.data = {
      baseUrl: new ServerUrl({ servers: document.servers }).url,
      envPrefix: settings.envPrefix,
      auth: Object.fromEntries(schemes.flatMap(([name, scheme]) => {
        const auth = new CliAuthEntry({
          name,
          scheme,
          envPrefix: settings.envPrefix,
          manyApiKeys,
          override: settings.auth[name],
        }).auth

        return auth === undefined ? [] : [[name, auth]]
      })),
      context: Object.entries(settings.contextParameters).map(([wire, { option, env }]) => ({
        wire,
        option,
        attribute: new CliWords({ text: option }).camel,
        env,
      })),
      scopes: Object.entries(settings.scopeParameters).map(([wire, { id, scopes }]) => ({ wire, id, scopes })),
    }

    this.register({ imports: { [LIB_REQUEST]: [{ name: 'CliApi', type: 'type' }] }, destinationPath: API_FILE })
  }

  override toString(): string {
    return `${JSON.stringify(this.data, null, 2)} satisfies CliApi`
  }
}
