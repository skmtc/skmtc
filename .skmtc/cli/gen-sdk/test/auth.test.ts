/**
 * The `auth` and `security` settings: the consumer names the environment
 * variables, and replaces a document's security when it is wrong, as
 * Cloudflare's is on about 1,000 operations.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import { run } from './run.ts'

const ok = { '200': { description: 'OK' } }

/** Cloudflare's schemes: a token, or an email and a key together. */
const document: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: { title: 'Cloudflare fixture', version: '1' },
  servers: [{ url: 'https://api.example.com/client/v4' }],
  security: [{ api_token: [] }, { api_email: [], api_key: [] }],
  components: {
    securitySchemes: {
      api_token: { type: 'http', scheme: 'bearer' },
      api_email: { type: 'apiKey', in: 'header', name: 'X-Auth-Email' },
      api_key: { type: 'apiKey', in: 'header', name: 'X-Auth-Key' },
    },
  },
  paths: {
    // As on 1,079 Cloudflare operations: one requirement that needs all three at once.
    '/zones': { get: { security: [{ api_email: [], api_key: [], api_token: [] }], responses: ok } },
    '/user': { get: { security: [], responses: ok } },
  },
}

const files = ['src/sdk/getApiZones.generated.ts', 'src/sdk/getApiUser.generated.ts']

Deno.test('without the settings, the default variable names and the document security apply', () => {
  const plain = run({ document, enrichments: { _generator: { envPrefix: 'CLOUDFLARE' } } })
  const api = plain.artifacts['src/sdk/api.generated.ts']

  assertStringIncludes(api, `"type": "bearer",\n      "env": "CLOUDFLARE_TOKEN"`)
  assertStringIncludes(api, `"name": "X-Auth-Key",\n      "env": "CLOUDFLARE_API_KEY"`)
  assertStringIncludes(
    plain.artifacts['src/sdk/getApiZones.generated.ts'],
    `security: [[api.auth.api_email, api.auth.api_key, api.auth.api_token]],`,
  )
  assertStringIncludes(plain.artifacts['src/sdk/getApiUser.generated.ts'], `security: [],`)
})

Deno.test('auth names a variable in place of its default, scheme by scheme', () => {
  const named = run({
    document,
    enrichments: { _generator: { envPrefix: 'CLOUDFLARE', auth: { api_token: { env: 'CLOUDFLARE_API_TOKEN' } } } },
  })
  const api = named.artifacts['src/sdk/api.generated.ts']

  assertStringIncludes(api, `"type": "bearer",\n      "env": "CLOUDFLARE_API_TOKEN"`)
  // The schemes the setting does not name keep their defaults.
  assertStringIncludes(api, `"name": "X-Auth-Email",\n      "env": "CLOUDFLARE_API_EMAIL"`)
  assertEquals(api.includes('"CLOUDFLARE_TOKEN"'), false)
  // The setting is not part of `api`.
  assertEquals(api.includes('security'), false)
})

Deno.test('security replaces the security of every operation, security: [] included', () => {
  const replaced = run({
    document,
    enrichments: { _generator: { security: [['api_token'], ['api_email', 'api_key']] } },
  })

  for (const file of files) {
    assertStringIncludes(
      replaced.artifacts[file],
      `security: [[api.auth.api_token], [api.auth.api_email, api.auth.api_key]],`,
      file,
    )
  }
})

Deno.test('a scheme name the document does not have fails each function, and names the scheme', () => {
  const typo = run({ document, enrichments: { _generator: { security: [['api_tokn']] } } })
  const messages = typo.logs.filter(({ level }) => level === 'ERROR').map(({ error, message }) =>
    error?.message ?? message
  )

  // The trap: an unknown name would otherwise send no credentials, with no sign of why.
  assertStringIncludes(messages[0] ?? '', '["api_tokn"]')

  for (const file of files) {
    assertEquals(typo.artifacts[file], undefined, file)
  }
})
