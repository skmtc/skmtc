/**
 * The `auth` and `security` generator enrichments (spec R28): the consumer
 * names the environment variables, and replaces a document's security when
 * it is wrong, as Cloudflare's is on about 1,000 operations.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { run } from './run.ts'
import { toDocumentObject, toResultTypes } from './support.ts'

const ok = { '200': { description: 'OK' } }

/** Cloudflare's schemes: a token, or an email and a key together. */
const document = toDocumentObject({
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
}, 'Cloudflare fixture')

/** `GET /zones` is `zones list`, and `GET /user` is `user list`. */
const commandFile = (artifacts: Record<string, string>, group: string): string =>
  artifacts[`src/cli/${group}/list.generated.ts`] ?? ''

Deno.test('without the enrichments, the default variable names and the document security apply', () => {
  const plain = run({ document, enrichments: { _generator: { envPrefix: 'CLOUDFLARE' } } })
  const api = plain.artifacts['src/cli/api.generated.ts']

  assertStringIncludes(api, `"type": "bearer",\n      "env": "CLOUDFLARE_TOKEN"`)
  assertStringIncludes(api, `"name": "X-Auth-Key",\n      "env": "CLOUDFLARE_API_KEY"`)
  assertStringIncludes(commandFile(plain.artifacts, 'zones'), `"security":[["api_email","api_key","api_token"]]`)
})

Deno.test('auth names a variable in place of its default, scheme by scheme', () => {
  const named = run({
    document,
    enrichments: { _generator: { envPrefix: 'CLOUDFLARE', auth: { api_token: { env: 'CLOUDFLARE_API_TOKEN' } } } },
  })
  const api = named.artifacts['src/cli/api.generated.ts']

  assertStringIncludes(api, `"type": "bearer",\n      "env": "CLOUDFLARE_API_TOKEN"`)
  // The schemes the enrichment does not name keep their defaults.
  assertStringIncludes(api, `"name": "X-Auth-Email",\n      "env": "CLOUDFLARE_API_EMAIL"`)
  assertEquals(api.includes('"CLOUDFLARE_TOKEN"'), false)
})

Deno.test('security replaces the security of every operation, security: [] included', () => {
  const replaced = run({
    document,
    enrichments: { _generator: { security: [['api_token'], ['api_email', 'api_key']] } },
  })

  for (const name of ['zones', 'user']) {
    assertStringIncludes(
      commandFile(replaced.artifacts, name),
      `"security":[["api_token"],["api_email","api_key"]]`,
      name,
    )
  }
})

Deno.test('a scheme name the document does not have fails each command, and names the scheme', () => {
  const typo = run({ document, enrichments: { _generator: { security: [['api_tokn']] } } })
  const messages = typo.logs.filter(({ level }) => level === 'ERROR').map(({ error, message }) =>
    error?.message ?? message
  )

  // The trap: an unknown name would otherwise send no credentials, with no sign of why.
  assertEquals(toResultTypes(typo.manifest.results).filter((result) => result === 'error').length, 2)
  assertStringIncludes(messages[0] ?? '', '["api_tokn"]')
  assertEquals(typo.artifacts['src/cli/zones/list.generated.ts'], undefined)
})
