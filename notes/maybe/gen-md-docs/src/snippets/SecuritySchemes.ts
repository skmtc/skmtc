import { List, nothing, SnippetBase, type GenerateContextType, type Nothing, type OasSecurityScheme } from '@skmtc/core'
import { match } from 'ts-pattern'
import { InlineCode } from './InlineCode.ts'

/** A security scheme of one type, by the `type` it declares. */
type SchemeOf<Type extends OasSecurityScheme['type']> = Extract<OasSecurityScheme, { type: Type }>

type HttpSchemeArgs = {
  context: GenerateContextType
  scheme: SchemeOf<'http'>
}

/** An HTTP authentication scheme: `HTTP bearer (JWT)`. */
export class HttpScheme extends SnippetBase {
  scheme: string
  bearerFormat: string | undefined

  constructor({ context, scheme }: HttpSchemeArgs) {
    super({ context })

    this.scheme = scheme.scheme
    this.bearerFormat = scheme.bearerFormat
  }

  override toString(): string {
    return this.bearerFormat !== undefined
      ? `HTTP ${this.scheme} (${this.bearerFormat})`
      : `HTTP ${this.scheme}`
  }
}

type ApiKeySchemeArgs = {
  context: GenerateContextType
  scheme: SchemeOf<'apiKey'>
}

/** An API key scheme: ``API key in header `X-API-Key` ``. */
export class ApiKeyScheme extends SnippetBase {
  location: string
  name: InlineCode

  constructor({ context, scheme }: ApiKeySchemeArgs) {
    super({ context })

    this.location = scheme.location
    this.name = new InlineCode({ context, value: scheme.name })
  }

  override toString(): string {
    return `API key in ${this.location} ${this.name}`
  }
}

type NamedSchemeArgs = {
  context: GenerateContextType
}

/** An OAuth2 scheme, by its kind alone: `OAuth2`. */
export class OAuth2Scheme extends SnippetBase {
  constructor({ context }: NamedSchemeArgs) {
    super({ context })
  }

  override toString(): string {
    return 'OAuth2'
  }
}

/** An OpenID Connect scheme, by its kind alone: `OpenID Connect`. */
export class OpenIdConnectScheme extends SnippetBase {
  constructor({ context }: NamedSchemeArgs) {
    super({ context })
  }

  override toString(): string {
    return 'OpenID Connect'
  }
}

/** The kind of a security scheme, as an operation page names it. */
export type SchemeKind = HttpScheme | ApiKeyScheme | OAuth2Scheme | OpenIdConnectScheme

type ToSchemeArgs = {
  context: GenerateContextType
  scheme: OasSecurityScheme
}

/** The kind of a security scheme, by its type: one dispatch, so each type reads only its own fields. */
export const toSchemeKind = ({ context, scheme }: ToSchemeArgs): SchemeKind =>
  match(scheme)
    .with({ type: 'http' }, http => new HttpScheme({ context, scheme: http }))
    .with({ type: 'apiKey' }, apiKey => new ApiKeyScheme({ context, scheme: apiKey }))
    .with({ type: 'oauth2' }, () => new OAuth2Scheme({ context }))
    .with({ type: 'openIdConnect' }, () => new OpenIdConnectScheme({ context }))
    .exhaustive()

type UrlFlowArgs = {
  context: GenerateContextType
  url: string
}

type AuthorizationCodeFlowArgs = {
  context: GenerateContextType
  authorizationUrl: string
  tokenUrl: string
}

/** The authorization code flow: ``authorization code (authorize `…`, token `…`)``. */
class AuthorizationCodeFlow extends SnippetBase {
  authorizationUrl: InlineCode
  tokenUrl: InlineCode

  constructor({ context, authorizationUrl, tokenUrl }: AuthorizationCodeFlowArgs) {
    super({ context })

    this.authorizationUrl = new InlineCode({ context, value: authorizationUrl })
    this.tokenUrl = new InlineCode({ context, value: tokenUrl })
  }

  override toString(): string {
    return `authorization code (authorize ${this.authorizationUrl}, token ${this.tokenUrl})`
  }
}

/** The client credentials flow: ``client credentials (token `…`)``. */
class ClientCredentialsFlow extends SnippetBase {
  tokenUrl: InlineCode

  constructor({ context, url }: UrlFlowArgs) {
    super({ context })

    this.tokenUrl = new InlineCode({ context, value: url })
  }

  override toString(): string {
    return `client credentials (token ${this.tokenUrl})`
  }
}

/** The implicit flow: ``implicit (authorize `…`)``. */
class ImplicitFlow extends SnippetBase {
  authorizationUrl: InlineCode

  constructor({ context, url }: UrlFlowArgs) {
    super({ context })

    this.authorizationUrl = new InlineCode({ context, value: url })
  }

  override toString(): string {
    return `implicit (authorize ${this.authorizationUrl})`
  }
}

/** The password flow: ``password (token `…`)``. */
class PasswordFlow extends SnippetBase {
  tokenUrl: InlineCode

  constructor({ context, url }: UrlFlowArgs) {
    super({ context })

    this.tokenUrl = new InlineCode({ context, value: url })
  }

  override toString(): string {
    return `password (token ${this.tokenUrl})`
  }
}

type OAuth2ScopeArgs = {
  context: GenerateContextType
  name: string
  /** What the scope grants; empty when the document does not say. */
  detail: string
}

/** One OAuth2 scope and what it grants: ``\`read:pets\` (Read your pets)``. */
class OAuth2Scope extends SnippetBase {
  name: InlineCode
  detail: string | undefined

  constructor({ context, name, detail }: OAuth2ScopeArgs) {
    super({ context })

    this.name = new InlineCode({ context, value: name })
    this.detail = detail === '' ? undefined : detail
  }

  override toString(): string {
    return this.detail !== undefined ? `${this.name} (${this.detail})` : `${this.name}`
  }
}

type OAuth2ScopesArgs = {
  context: GenerateContextType
  /** The scopes of every flow: at least one. */
  scopes: Record<string, string>
}

/** The scopes an OAuth2 scheme offers across its flows: ``scopes: `read` (Read), `write` ``. */
class OAuth2Scopes extends SnippetBase {
  scopes: List<OAuth2Scope>

  constructor({ context, scopes }: OAuth2ScopesArgs) {
    super({ context })

    this.scopes = new List(Object.entries(scopes).map(([name, detail]) => new OAuth2Scope({ context, name, detail })))
  }

  /** `nothing` when no flow offers a scope. */
  static from({ context, scopes }: OAuth2ScopesArgs): OAuth2Scopes | Nothing {
    return Object.keys(scopes).length === 0 ? nothing : new OAuth2Scopes({ context, scopes })
  }

  override toString(): string {
    return `scopes: ${this.scopes}`
  }
}

type OAuth2DetailArgs = {
  context: GenerateContextType
  scheme: SchemeOf<'oauth2'>
}

/** One part of an {@link OAuth2Detail}: a flow, or the scopes of every flow. */
type OAuth2Part = AuthorizationCodeFlow | ClientCredentialsFlow | ImplicitFlow | PasswordFlow | OAuth2Scopes

/**
 * An OAuth2 scheme as the index describes it: its flows with their URLs, then
 * the scopes of every flow — ``OAuth2 — client credentials (token `…`); scopes: `read` ``.
 */
export class OAuth2Detail extends SnippetBase {
  /** `OAuth2`, then its parts when it has any. */
  detail: List<string | List<OAuth2Part>>

  constructor({ context, scheme }: OAuth2DetailArgs) {
    super({ context })

    const { flows } = scheme
    const scopes = {
      ...flows.implicit?.scopes,
      ...flows.password?.scopes,
      ...flows.clientCredentials?.scopes,
      ...flows.authorizationCode?.scopes
    }

    const parts = new List<OAuth2Part>(
      [
        flows.authorizationCode !== undefined
          ? new AuthorizationCodeFlow({
              context,
              authorizationUrl: flows.authorizationCode.authorizationUrl,
              tokenUrl: flows.authorizationCode.tokenUrl
            })
          : nothing,
        flows.clientCredentials !== undefined
          ? new ClientCredentialsFlow({ context, url: flows.clientCredentials.tokenUrl })
          : nothing,
        flows.implicit !== undefined
          ? new ImplicitFlow({ context, url: flows.implicit.authorizationUrl })
          : nothing,
        flows.password !== undefined ? new PasswordFlow({ context, url: flows.password.tokenUrl }) : nothing,
        OAuth2Scopes.from({ context, scopes })
      ],
      '; '
    )

    this.detail = new List<string | List<OAuth2Part>>(['OAuth2', parts], ' — ')
  }

  override toString(): string {
    return `${this.detail}`
  }
}

type OpenIdConnectDetailArgs = {
  context: GenerateContextType
  scheme: SchemeOf<'openIdConnect'>
}

/** An OpenID Connect scheme as the index describes it: ``OpenID Connect (`https://…`)``. */
export class OpenIdConnectDetail extends SnippetBase {
  url: InlineCode

  constructor({ context, scheme }: OpenIdConnectDetailArgs) {
    super({ context })

    this.url = new InlineCode({ context, value: scheme.openIdConnectUrl })
  }

  override toString(): string {
    return `OpenID Connect (${this.url})`
  }
}

/** A security scheme as the index describes it. */
export type SchemeDetail = HttpScheme | ApiKeyScheme | OAuth2Detail | OpenIdConnectDetail

/**
 * A security scheme as the index describes it, by its type: the kind for an
 * HTTP or API key scheme, and the details only the index shows for OAuth2
 * (flows and scopes) and OpenID Connect (its URL).
 */
export const toSchemeDetail = ({ context, scheme }: ToSchemeArgs): SchemeDetail =>
  match(scheme)
    .with({ type: 'http' }, http => new HttpScheme({ context, scheme: http }))
    .with({ type: 'apiKey' }, apiKey => new ApiKeyScheme({ context, scheme: apiKey }))
    .with({ type: 'oauth2' }, oauth2 => new OAuth2Detail({ context, scheme: oauth2 }))
    .with({ type: 'openIdConnect' }, openIdConnect => new OpenIdConnectDetail({ context, scheme: openIdConnect }))
    .exhaustive()
