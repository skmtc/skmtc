import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { OasOAuth2FlowsData } from './security-scheme-types.ts'

export type SecuritySchemeFields =
  | HttpSecuritySchemeFields
  | ApiKeySecuritySchemeFields
  | OAuth2SecuritySchemeFields
  | OpenIdSecuritySchemeFields

export type HttpSecuritySchemeFields = {
  description: Maybe<string>
  deprecated?: boolean
  scheme: string
  bearerFormat: Maybe<string>
}

export type ApiKeySecuritySchemeFields = {
  description: Maybe<string>
  deprecated?: boolean
  name: string
  in: 'header' | 'query' | 'cookie'
}

/** The authorization code flow of an OAuth2 scheme. */
export type OasAuthorizationCodeOAuth2Flow = {
  authorizationUrl: string
  tokenUrl: string
  refreshUrl: Maybe<string>
  scopes: Readonly<Record<string, string>>
}

/** The client credentials flow of an OAuth2 scheme. */
export type OasClientCredentialsOAuth2Flow = {
  tokenUrl: string
  refreshUrl: Maybe<string>
  scopes: Readonly<Record<string, string>>
}

/** The implicit flow of an OAuth2 scheme. */
export type OasImplicitOAuth2Flow = {
  authorizationUrl: string
  refreshUrl: Maybe<string>
  scopes: Readonly<Record<string, string>>
}

/** The password flow of an OAuth2 scheme. */
export type OasPasswordOAuth2Flow = {
  tokenUrl: string
  refreshUrl: Maybe<string>
  scopes: Readonly<Record<string, string>>
}

/** The device authorization flow of an OAuth2 scheme (OpenAPI 3.2). */
export type OasDeviceAuthorizationOAuth2Flow = {
  deviceAuthorizationUrl: string
  tokenUrl: string
  refreshUrl: Maybe<string>
  /** `nothing` when the document leaves it out, which the parser accepts for this flow only. */
  scopes: Maybe<Readonly<Record<string, string>>>
}

/** The flows of an OAuth2 scheme. One that the document leaves out is `nothing`. */
export type OasOAuth2Flows = {
  authorizationCode: Maybe<OasAuthorizationCodeOAuth2Flow>
  clientCredentials: Maybe<OasClientCredentialsOAuth2Flow>
  implicit: Maybe<OasImplicitOAuth2Flow>
  password: Maybe<OasPasswordOAuth2Flow>
  deviceAuthorization: Maybe<OasDeviceAuthorizationOAuth2Flow>
}

export type OAuth2SecuritySchemeFields = {
  description: Maybe<string>
  deprecated?: boolean
  oauth2MetadataUrl: Maybe<string>
  flows: OasOAuth2Flows
}

export type OpenIdSecuritySchemeFields = {
  description: Maybe<string>
  deprecated?: boolean
  openIdConnectUrl: string
}

/** `OpenAPIV3.HttpSecurityScheme` with the OpenAPI 3.2 `deprecated` field. */
export type HttpSecuritySchemeJson = OpenAPIV3.HttpSecurityScheme & { deprecated?: boolean }

/** `OpenAPIV3.ApiKeySecurityScheme` with the OpenAPI 3.2 `deprecated` field. */
export type ApiKeySecuritySchemeJson = OpenAPIV3.ApiKeySecurityScheme & { deprecated?: boolean }

/** `OpenAPIV3.OpenIdSecurityScheme` with the OpenAPI 3.2 `deprecated` field. */
export type OpenIdSecuritySchemeJson = OpenAPIV3.OpenIdSecurityScheme & { deprecated?: boolean }

export class OasHttpSecurityScheme {
  oasType: 'securityScheme' = 'securityScheme'
  type: 'http' = 'http'
  description: Maybe<string>
  deprecated: boolean | undefined
  scheme: string
  /** A hint of how the bearer token is formatted (`JWT`), or `nothing` */
  bearerFormat: Maybe<string>

  constructor(fields: HttpSecuritySchemeFields) {
    this.description = fields.description
    this.deprecated = fields.deprecated
    this.scheme = fields.scheme
    this.bearerFormat = fields.bearerFormat
  }

  isRef(): this is OasRef<'securityScheme'> {
    return false
  }

  /** Always `false`: `readOnly` is a schema keyword. */
  isReadOnly(): boolean {
    return false
  }

  /** Always `false`: `writeOnly` is a schema keyword. */
  isWriteOnly(): boolean {
    return false
  }

  resolve(): OasHttpSecurityScheme {
    return this
  }

  resolveOnce(): OasHttpSecurityScheme {
    return this
  }
}

export class OasApiKeySecurityScheme {
  oasType: 'securityScheme' = 'securityScheme'
  type: 'apiKey' = 'apiKey'
  description: Maybe<string>
  deprecated: boolean | undefined
  name: string
  location: 'query' | 'header' | 'cookie'

  constructor(fields: ApiKeySecuritySchemeFields) {
    this.description = fields.description
    this.deprecated = fields.deprecated
    this.name = fields.name
    this.location = fields.in
  }

  isRef(): this is OasRef<'securityScheme'> {
    return false
  }

  /** Always `false`: `readOnly` is a schema keyword. */
  isReadOnly(): boolean {
    return false
  }

  /** Always `false`: `writeOnly` is a schema keyword. */
  isWriteOnly(): boolean {
    return false
  }

  resolve(): OasApiKeySecurityScheme {
    return this
  }

  resolveOnce(): OasApiKeySecurityScheme {
    return this
  }
}

/**
 * `OpenAPIV3.OAuth2SecurityScheme` with the OpenAPI 3.2 fields:
 * `deprecated`, `oauth2MetadataUrl` and the `deviceAuthorization` flow.
 */
export type OAuth2SecuritySchemeJson = OpenAPIV3.OAuth2SecurityScheme & {
  deprecated?: boolean
  oauth2MetadataUrl?: string
  flows: OasOAuth2FlowsData
}

export class OasOAuth2SecurityScheme {
  oasType: 'securityScheme' = 'securityScheme'
  type: 'oauth2' = 'oauth2'
  description: Maybe<string>
  deprecated: boolean | undefined
  /** URL of the authorization server's metadata (OpenAPI 3.2), or `nothing` */
  oauth2MetadataUrl: Maybe<string>
  flows: OasOAuth2Flows

  constructor(fields: OAuth2SecuritySchemeFields) {
    this.description = fields.description
    this.deprecated = fields.deprecated
    this.oauth2MetadataUrl = fields.oauth2MetadataUrl
    this.flows = fields.flows
  }

  isRef(): this is OasRef<'securityScheme'> {
    return false
  }

  /** Always `false`: `readOnly` is a schema keyword. */
  isReadOnly(): boolean {
    return false
  }

  /** Always `false`: `writeOnly` is a schema keyword. */
  isWriteOnly(): boolean {
    return false
  }

  resolve(): OasOAuth2SecurityScheme {
    return this
  }

  resolveOnce(): OasOAuth2SecurityScheme {
    return this
  }
}

export class OasOpenIdSecurityScheme {
  oasType: 'securityScheme' = 'securityScheme'
  type: 'openIdConnect' = 'openIdConnect'
  description: Maybe<string>
  deprecated: boolean | undefined
  openIdConnectUrl: string

  constructor(fields: OpenIdSecuritySchemeFields) {
    this.description = fields.description
    this.deprecated = fields.deprecated
    this.openIdConnectUrl = fields.openIdConnectUrl
  }

  isRef(): this is OasRef<'securityScheme'> {
    return false
  }

  /** Always `false`: `readOnly` is a schema keyword. */
  isReadOnly(): boolean {
    return false
  }

  /** Always `false`: `writeOnly` is a schema keyword. */
  isWriteOnly(): boolean {
    return false
  }

  resolve(): OasOpenIdSecurityScheme {
    return this
  }

  resolveOnce(): OasOpenIdSecurityScheme {
    return this
  }
}

/**
 * A security scheme of the document. Its `type` shows which one it is:
 * `'http'`, `'apiKey'`, `'oauth2'` or `'openIdConnect'`.
 *
 * Core does not parse `mutualTLS` schemes. The parser logs an
 * `INVALID_SECURITY_SCHEME` issue for each one and leaves it out.
 */
export type OasSecurityScheme =
  | OasHttpSecurityScheme
  | OasApiKeySecurityScheme
  | OasOAuth2SecurityScheme
  | OasOpenIdSecurityScheme
