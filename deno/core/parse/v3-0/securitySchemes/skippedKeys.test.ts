import { nothing, Present } from '@/dsl/Nothing.ts'
import { assertEquals } from '@std/assert'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import {
  OasApiKeySecurityScheme,
  OasHttpSecurityScheme,
  OasOAuth2SecurityScheme,
  OasOpenIdSecurityScheme
} from '@/oas/securitySchemes/SecurityScheme.ts'
import { toSecuritySchemesV3 } from '@/parse/v3-0/securitySchemes/toSecuritySchemes.ts'
import { fillers } from '@/testing/mod.ts'

const parseSecuritySchemes = (securitySchemes: unknown) => {
  const documentObject = toDocumentObject(
    {
      openapi: '3.0.3',
      info: { title: 't', version: '0' },
      paths: {},
      components: { securitySchemes }
    },
    'security schemes document'
  )
  const context = new ParseContext({
    input: { type: 'oas', value: documentObject },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const result = toSecuritySchemesV3({
    securitySchemes: documentObject.components?.securitySchemes,
    stackTrail: new StackTrail(['TEST']),
    context
  })

  return {
    result,
    issues: context.issues.map(({ level, type, location }) => ({ level, type, location }))
  }
}

Deno.test('v3-0 security schemes - unknown keys warn and stay off the IR', () => {
  const { result, issues } = parseSecuritySchemes({
    basic: { type: 'http', scheme: 'basic', deprecated: true },
    oidc: {
      type: 'openIdConnect',
      openIdConnectUrl: 'https://example.com/.well-known/openid-configuration',
      deprecated: true
    },
    legacyKey: {
      type: 'apiKey',
      name: 'key',
      in: 'header',
      deprecated: true,
      'x-internal': true
    },
    oauth: {
      type: 'oauth2',
      oauth2MetadataUrl: 'https://example.com/.well-known/oauth-authorization-server',
      flows: {
        implicit: { authorizationUrl: 'https://example.com/authorize', scopes: {} },
        deviceAuthorization: {
          deviceAuthorizationUrl: 'https://example.com/device',
          tokenUrl: 'https://example.com/token'
        }
      }
    }
  })

  assertEquals(issues, [
    { level: 'warning', type: 'UNEXPECTED_PROPERTY', location: 'TEST:basic:deprecated' },
    { level: 'warning', type: 'UNEXPECTED_PROPERTY', location: 'TEST:oidc:deprecated' },
    { level: 'warning', type: 'UNEXPECTED_PROPERTY', location: 'TEST:legacyKey:deprecated' },
    { level: 'warning', type: 'UNEXPECTED_PROPERTY', location: 'TEST:oauth:oauth2MetadataUrl' },
    {
      level: 'warning',
      type: 'UNEXPECTED_PROPERTY',
      location: 'TEST:oauth:flows:deviceAuthorization'
    }
  ])

  assertEquals(result, {
    basic: new OasHttpSecurityScheme({ ...fillers.OasHttpSecurityScheme, scheme: 'basic' }),
    oidc: new OasOpenIdSecurityScheme({
      ...fillers.OasOpenIdSecurityScheme,
      openIdConnectUrl: 'https://example.com/.well-known/openid-configuration'
    }),
    legacyKey: new OasApiKeySecurityScheme({ ...fillers.OasApiKeySecurityScheme, name: 'key', in: 'header' }),
    oauth: new OasOAuth2SecurityScheme({
      ...fillers.OasOAuth2SecurityScheme,
      flows: {
        ...fillers.OasOAuth2Flows,
        implicit: new Present({ refreshUrl: nothing, authorizationUrl: 'https://example.com/authorize', scopes: {} })
      }
    })
  })
})
