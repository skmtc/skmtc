import type { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OpenAPIV3 } from 'openapi-types'

export type SecuritySchemeFields =
  | HttpSecuritySchemeFields
  | ApiKeySecuritySchemeFields
  | OAuth2SecuritySchemeFields
  | OpenIdSecuritySchemeFields

export type HttpSecuritySchemeFields = {
  description?: Maybe<string> | undefined
  deprecated?: boolean
  scheme: string
  bearerFormat?: string
}

export type ApiKeySecuritySchemeFields = {
  description?: Maybe<string> | undefined
  deprecated?: boolean
  name: string
  in: 'header' | 'query' | 'cookie'
}

export type OAuth2SecuritySchemeFields = {
  description?: Maybe<string> | undefined
  deprecated?: boolean
  oauth2MetadataUrl?: string
  flows: {
    authorizationCode?: {
      authorizationUrl: string
      tokenUrl: string
      refreshUrl?: string | undefined
      scopes: Record<string, string>
    }
    clientCredentials?: {
      tokenUrl: string
      refreshUrl?: string | undefined
      scopes: Record<string, string>
    }
    implicit?: {
      authorizationUrl: string
      refreshUrl?: string | undefined
      scopes: Record<string, string>
    }
    password?: {
      tokenUrl: string
      refreshUrl?: string | undefined
      scopes: Record<string, string>
    }
    deviceAuthorization?: {
      deviceAuthorizationUrl: string
      tokenUrl: string
      refreshUrl?: string | undefined
      scopes?: Record<string, string> | undefined
    }
  }
}

export type OpenIdSecuritySchemeFields = {
  description?: Maybe<string> | undefined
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
  bearerFormat: string | undefined

  constructor(fields: HttpSecuritySchemeFields) {
    this.description = toProse(fields.description)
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

  toJsonSchema(): HttpSecuritySchemeJson {
    return {
      type: 'http',
      description: omitNothing(this.description),
      ...(this.deprecated === undefined ? {} : { deprecated: this.deprecated }),
      scheme: this.scheme,
      bearerFormat: this.bearerFormat
    }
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
    this.description = toProse(fields.description)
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

  toJsonSchema(): ApiKeySecuritySchemeJson {
    return {
      type: 'apiKey',
      ...(this.deprecated === undefined ? {} : { deprecated: this.deprecated }),
      name: this.name,
      in: this.location
    }
  }
}

/**
 * `OpenAPIV3.OAuth2SecurityScheme` with the OpenAPI 3.2 fields:
 * `deprecated`, `oauth2MetadataUrl` and the `deviceAuthorization` flow.
 */
export type OAuth2SecuritySchemeJson = OpenAPIV3.OAuth2SecurityScheme & {
  deprecated?: boolean
  oauth2MetadataUrl?: string
  flows: OAuth2SecuritySchemeFields['flows']
}

export class OasOAuth2SecurityScheme {
  oasType: 'securityScheme' = 'securityScheme'
  type: 'oauth2' = 'oauth2'
  description: Maybe<string>
  deprecated: boolean | undefined
  oauth2MetadataUrl: string | undefined
  flows: {
    authorizationCode?: {
      authorizationUrl: string
      tokenUrl: string
      refreshUrl?: string | undefined
      scopes: Record<string, string>
    }
    clientCredentials?: {
      tokenUrl: string
      refreshUrl?: string | undefined
      scopes: Record<string, string>
    }
    implicit?: {
      authorizationUrl: string
      refreshUrl?: string | undefined
      scopes: Record<string, string>
    }
    password?: {
      tokenUrl: string
      refreshUrl?: string | undefined
      scopes: Record<string, string>
    }
    deviceAuthorization?: {
      deviceAuthorizationUrl: string
      tokenUrl: string
      refreshUrl?: string | undefined
      scopes?: Record<string, string> | undefined
    }
  }

  constructor(fields: OAuth2SecuritySchemeFields) {
    this.description = toProse(fields.description)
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

  toJsonSchema(): OAuth2SecuritySchemeJson {
    return {
      type: 'oauth2',
      description: omitNothing(this.description),
      ...(this.deprecated === undefined ? {} : { deprecated: this.deprecated }),
      ...(this.oauth2MetadataUrl === undefined
        ? {}
        : { oauth2MetadataUrl: this.oauth2MetadataUrl }),
      flows: {
        authorizationCode: this.flows.authorizationCode,
        clientCredentials: this.flows.clientCredentials,
        implicit: this.flows.implicit,
        password: this.flows.password,
        ...(this.flows.deviceAuthorization === undefined
          ? {}
          : { deviceAuthorization: this.flows.deviceAuthorization })
      }
    }
  }
}

export class OasOpenIdSecurityScheme {
  oasType: 'securityScheme' = 'securityScheme'
  type: 'openIdConnect' = 'openIdConnect'
  description: Maybe<string>
  deprecated: boolean | undefined
  openIdConnectUrl: string

  constructor(fields: OpenIdSecuritySchemeFields) {
    this.description = toProse(fields.description)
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

  toJsonSchema(): OpenIdSecuritySchemeJson {
    return {
      type: 'openIdConnect',
      description: omitNothing(this.description),
      ...(this.deprecated === undefined ? {} : { deprecated: this.deprecated }),
      openIdConnectUrl: this.openIdConnectUrl
    }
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
