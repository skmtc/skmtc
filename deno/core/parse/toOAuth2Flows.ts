import { Maybe } from '@/dsl/Nothing.ts'
import type { OasOAuth2FlowsData } from '@/oas/securitySchemes/security-scheme-types.ts'
import type { OasOAuth2Flows } from '@/oas/securitySchemes/SecurityScheme.ts'

/** The flows of an OAuth2 scheme, from the checked JSON. Shared by the 3.0, 3.1 and 3.2 parsers. */
export const toOAuth2Flows = ({
  authorizationCode,
  clientCredentials,
  implicit,
  password,
  deviceAuthorization
}: OasOAuth2FlowsData): OasOAuth2Flows => ({
  authorizationCode: Maybe.fromUndefined(authorizationCode).map(flow => ({
    ...flow,
    refreshUrl: Maybe.fromUndefined(flow.refreshUrl)
  })),
  clientCredentials: Maybe.fromUndefined(clientCredentials).map(flow => ({
    ...flow,
    refreshUrl: Maybe.fromUndefined(flow.refreshUrl)
  })),
  implicit: Maybe.fromUndefined(implicit).map(flow => ({
    ...flow,
    refreshUrl: Maybe.fromUndefined(flow.refreshUrl)
  })),
  password: Maybe.fromUndefined(password).map(flow => ({
    ...flow,
    refreshUrl: Maybe.fromUndefined(flow.refreshUrl)
  })),
  deviceAuthorization: Maybe.fromUndefined(deviceAuthorization).map(flow => ({
    ...flow,
    refreshUrl: Maybe.fromUndefined(flow.refreshUrl),
    scopes: Maybe.fromUndefined(flow.scopes)
  }))
})
