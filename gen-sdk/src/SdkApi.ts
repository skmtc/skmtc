import { type GenerateContextType, type OasSecurityScheme, toGeneratorEnrichment } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import invariant from 'tiny-invariant'
import { match, P } from 'ts-pattern'
import denoJson from '../deno.json' with { type: 'json' }
import { API_FILE, LIB_REQUEST, toConstantName } from './base.ts'
import { generatorEnrichmentSchema } from './enrichments.ts'

/** One way to authenticate, as the request base file reads it. */
type AuthShape =
  | { type: 'bearer'; env: string }
  | { type: 'basic'; usernameEnv: string; passwordEnv: string }
  | { type: 'apiKey'; in: 'header' | 'query' | 'cookie'; name: string; env: string }

/** Arguments for {@link toAuth}. */
type ToAuthArgs = {
  /** The scheme's name under `components.securitySchemes`. */
  name: string
  scheme: OasSecurityScheme
  envPrefix: string
  /** Whether the document has more than one `apiKey` scheme, so each needs its own variable. */
  manyApiKeys: boolean
}

/**
 * One security scheme and its environment variables. A bearer token, OAuth 2
 * and OpenID Connect read `<PREFIX>_TOKEN`. Basic reads `<PREFIX>_USERNAME`
 * and `<PREFIX>_PASSWORD`. An API key reads `<PREFIX>_API_KEY`, or
 * `<PREFIX>_<SCHEME>` when there are several. `undefined` for a scheme that
 * has no way in from the environment.
 */
const toAuth = ({ name, scheme, envPrefix, manyApiKeys }: ToAuthArgs): AuthShape | undefined =>
  match(scheme)
    .returnType<AuthShape | undefined>()
    .with({ type: 'http', scheme: P.when((value) => value.toLowerCase() === 'bearer') }, () => ({
      type: 'bearer',
      env: `${envPrefix}_TOKEN`,
    }))
    .with({ type: 'http', scheme: P.when((value) => value.toLowerCase() === 'basic') }, () => ({
      type: 'basic',
      usernameEnv: `${envPrefix}_USERNAME`,
      passwordEnv: `${envPrefix}_PASSWORD`,
    }))
    .with({ type: P.union('oauth2', 'openIdConnect') }, () => ({ type: 'bearer', env: `${envPrefix}_TOKEN` }))
    .with({ type: 'apiKey' }, ({ name: keyName, location }) => ({
      type: 'apiKey',
      in: location,
      name: keyName,
      env: manyApiKeys ? `${envPrefix}_${toConstantName(name)}` : `${envPrefix}_API_KEY`,
    }))
    // Other HTTP schemes, such as digest, have no way in from the environment.
    .otherwise(() => undefined)

/** Arguments for {@link ApiDocument}. */
type ApiDocumentArgs = {
  context: GenerateContextType
}

/** What the document and the settings say about the API as a whole. */
export class ApiDocument {
  /** The first server's URL, with the default of each of its variables. `''` with no server. */
  baseUrl: string
  /** `<PREFIX>` of every environment variable: the `envPrefix` setting, else `info.title` in upper snake case. */
  envPrefix: string
  /** By scheme name. A scheme with no way in from the environment is left out. */
  auth: Record<string, AuthShape>

  constructor({ context }: ApiDocumentArgs) {
    invariant(context.document.type === 'oas', 'gen-sdk reads an OpenAPI document only')

    const document = context.document.value
    const enrichment = toGeneratorEnrichment(context, denoJson.name, generatorEnrichmentSchema) ?? {}
    const envPrefix = enrichment.envPrefix ?? toConstantName(document.info.title)
    const schemes = Object.entries(document.components.securitySchemes).map((
      [name, scheme],
    ) => ({ name, scheme: scheme.resolve() }))
    const manyApiKeys = schemes.filter(({ scheme }) => scheme.type === 'apiKey').length > 1

    this.baseUrl = document.servers.slice(0, 1).map((server) =>
      Object.entries(server.variables).reduce(
        (url, [name, variable]) => url.replaceAll(`{${name}}`, variable.default),
        server.url,
      )
    ).join('')
    this.envPrefix = envPrefix
    this.auth = Object.fromEntries(schemes.flatMap(({ name, scheme }) => {
      const auth = toAuth({ name, scheme, envPrefix, manyApiKeys })

      return auth === undefined ? [] : [[name, auth]]
    }))
  }
}

/** Arguments for {@link SdkApi}. */
type SdkApiArgs = {
  context: GenerateContextType
  document: ApiDocument
}

/**
 * `api` in `@/sdk/api.generated.ts`: the base URL, the environment prefix and
 * every security scheme. It is data that the request base file reads, so it
 * is written as an object literal.
 */
export class SdkApi extends TsSnippet {
  document: ApiDocument

  constructor({ context, document }: SdkApiArgs) {
    super({ context })

    this.document = document

    this.register({ imports: { [LIB_REQUEST]: [{ name: 'Api', type: 'type' }] }, destinationPath: API_FILE })
  }

  override toString(): string {
    return `${JSON.stringify(this.document, null, 2)} satisfies Api`
  }
}
