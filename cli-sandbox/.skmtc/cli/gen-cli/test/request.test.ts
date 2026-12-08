/**
 * M2: each command's action sends its request through the run base file,
 * and `api` carries the base URL, the credentials and the context
 * parameters (spec R8, R23, R26 to R30, R35).
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { forgeDocument } from './settingsFixtures.ts'
import { run } from './run.ts'
import { toDocumentObject } from './support.ts'

const forge = run({
  document: forgeDocument,
  enrichments: {
    _generator: { contextParameters: { account_id: { option: 'account', env: 'FIXTURE_API_ACCOUNT_ID' } } },
  },
})

Deno.test('api holds the base URL with its server variables filled in, the auth schemes and the context parameters', () => {
  assertEquals(
    forge.artifacts['src/cli/api.generated.ts'],
    `import type {CliApi} from '@/cli/lib/request.ts'

export const api = {
  "baseUrl": "https://api.example.com/client/v4",
  "envPrefix": "FIXTURE_API",
  "auth": {
    "bearerAuth": {
      "type": "bearer",
      "env": "FIXTURE_API_TOKEN"
    }
  },
  "context": [
    {
      "wire": "account_id",
      "option": "account",
      "attribute": "account",
      "env": "FIXTURE_API_ACCOUNT_ID"
    }
  ],
  "scopes": []
} satisfies CliApi;
`,
  )
})

Deno.test('a command ends in an action that passes its request and its params schema to run', () => {
  const list = forge.artifacts['src/cli/d1/list.generated.ts']

  assertStringIncludes(
    list,
    `.action(function () { return run(this, api, {"command":"d1 list","method":"GET","path":"/accounts/{account_id}/d1/database","positionals":[],"options":[{"attribute":"name","wire":"name","path":["name"],"cli":"name"},{"attribute":"page","wire":"page","path":["page"],"cli":"page"},{"attribute":"order","wire":"order","path":["order"],"cli":"order"}],"query":[{"name":"name","explode":true},{"name":"page","explode":true},{"name":"order","explode":true}],"headers":[],"security":[["bearerAuth"]],"sensitive":[],"body":null,"confirm":null,"text":false}, {params: D1ListCommandParams}) })`,
  )
  assertStringIncludes(list, `import {run} from '@/cli/lib/run.ts'`)
  assertStringIncludes(list, `import {api} from '@/cli/api.generated.ts'`)
  assertStringIncludes(list, '.exitOverride(exitOnCommanderError)')
})

Deno.test('an option takes the attribute name commander gives its value', () => {
  // The trap: `--force-query` is `forceQuery` to commander, not `force-query`.
  assertStringIncludes(
    forge.artifacts['src/cli/d1/time-travel/restore.generated.ts'],
    '{"attribute":"forceQuery","wire":"force","path":["force"],"cli":"force-query"}',
  )
})

Deno.test('an operation with security: [] sends no credentials, whatever the document says', () => {
  const open = run({
    document: toDocumentObject({
      ...forgeDocument,
      paths: {
        '/ping': {
          get: {
            'x-forge-group-name': 'd1',
            'x-forge-method-name': 'ping',
            security: [],
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'open'),
  })

  assertStringIncludes(open.artifacts['src/cli/d1/ping.generated.ts'], '"security":[]')
})

Deno.test('the program has a global --base-url, and every command and group overrides the exit code', () => {
  assertStringIncludes(forge.artifacts['src/cli/index.generated.ts'], `.option('--base-url <value>'`)

  for (const [path, content] of Object.entries(forge.artifacts)) {
    if (path !== 'src/cli/api.generated.ts') {
      assertStringIncludes(content, '.exitOverride(exitOnCommanderError)', path)
    }
  }
})
