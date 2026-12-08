import { assertEquals, assertStringIncludes } from '@std/assert'
import { sdkDocument } from './fixtures.ts'
import { run } from './run.ts'

/**
 * `text` after `deno fmt`, so that a test compares the code and not its
 * layout. The generator leaves a blank line for each part an operation does
 * not have; the consumer formats the output.
 */
const toFormatted = async (text: string): Promise<string> => {
  const child = new Deno.Command('deno', {
    args: ['fmt', '--ext=ts', '--no-semicolons', '--single-quote', '--line-width=120', '-'],
    stdin: 'piped',
    stdout: 'piped',
    stderr: 'piped',
  }).spawn()
  const writer = child.stdin.getWriter()

  await writer.write(new TextEncoder().encode(text))
  await writer.close()

  const { code, stdout, stderr } = await child.output()

  if (code !== 0) {
    throw new Error(`deno fmt failed: ${new TextDecoder().decode(stderr)}`)
  }

  return new TextDecoder().decode(stdout)
}

const { artifacts, manifest } = run({ document: sdkDocument })

const toFile = (name: string): Promise<string> => toFormatted(artifacts[`src/sdk/${name}.generated.ts`])

Deno.test('every operation with no body, or a body the SDK can encode, has a file, and no subject fails', () => {
  // `POST /databases/{database_id}/feed` takes XML only, so it has no file.
  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/sdk/api.generated.ts',
    'src/sdk/createApiDatabases.generated.ts',
    'src/sdk/createApiDatabasesDatabaseIdImport.generated.ts',
    'src/sdk/createApiDatabasesDatabaseIdPing.generated.ts',
    'src/sdk/createApiDatabasesDatabaseIdRows.generated.ts',
    'src/sdk/createApiTokens.generated.ts',
    'src/sdk/createApiTokensRefresh.generated.ts',
    'src/sdk/getApiDatabases.generated.ts',
    'src/sdk/getApiDatabasesDatabaseId.generated.ts',
    'src/sdk/getApiHealth.generated.ts',
    'src/sdk/patchApiDatabasesDatabaseIdName.generated.ts',
    'src/sdk/updateApiDatabasesDatabaseIdDump.generated.ts',
    'src/sdk/updateApiDatabasesDatabaseIdLabels.generated.ts',
    'src/sdk/updateApiDatabasesDatabaseIdNote.generated.ts',
    'src/types/Database.generated.ts',
    'src/types/NewDatabase.generated.ts',
  ])
  assertEquals(JSON.stringify(manifest.results).includes('"error"'), false)
})

Deno.test('a multipart body is a form, and a binary property of it is a Blob', async () => {
  const upload = await toFile('createApiDatabasesDatabaseIdImport')

  assertStringIncludes(upload, `body: { file: Blob; label?: string | undefined }`)
  assertStringIncludes(upload, `body: multipartBody(args.body),`)
})

Deno.test('a raw body is sent as it is, with its media type: bytes with no schema, text for a string', async () => {
  const dump = await toFile('updateApiDatabasesDatabaseIdDump')
  const note = await toFile('updateApiDatabasesDatabaseIdNote')

  assertStringIncludes(dump, `body: Blob`)
  assertStringIncludes(dump, `body: rawBody(args.body, 'application/octet-stream'),`)
  assertStringIncludes(note, `body?: string | undefined`)
  assertStringIncludes(note, `body: rawBody(args.body, 'text/plain'),`)
})

Deno.test('an application/octet-stream body is bytes, also when the document says it is a string', async () => {
  // The trap: text is sent as UTF-8, which changes bytes that are not text.
  const loose = run({
    document: {
      ...sdkDocument,
      paths: {
        '/blob': {
          put: {
            requestBody: { required: true, content: { 'application/octet-stream': { schema: { type: 'string' } } } },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    },
  })

  assertStringIncludes(
    await toFormatted(loose.artifacts['src/sdk/updateApiBlob.generated.ts']),
    `export type UpdateApiBlobRequestArgs = { body: Blob }`,
  )
})

Deno.test('a body with a raw media type next to another takes bytes too, and sends them as the raw type', async () => {
  // Cloudflare's Workers script upload: a form, or the script as text.
  const either = run({
    document: {
      ...sdkDocument,
      paths: {
        '/scripts/{name}': {
          put: {
            parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }],
            requestBody: {
              required: true,
              content: {
                'multipart/form-data': {
                  schema: { type: 'object', properties: { metadata: { type: 'string' } } },
                },
                'text/javascript': { schema: { type: 'string' } },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    },
  })
  const script = await toFormatted(either.artifacts['src/sdk/updateApiScriptsName.generated.ts'])

  assertStringIncludes(
    script,
    `export type UpdateApiScriptsNameRequestArgs = { path: { name: string }; body: { metadata?: string | undefined } | Blob }`,
  )
  assertStringIncludes(
    script,
    `body: args.body instanceof Blob ? rawBody(args.body, 'text/javascript') : multipartBody(args.body),`,
  )
})

Deno.test('a form body is URL-encoded, and a JSON body of another media type names it', async () => {
  assertStringIncludes(await toFile('createApiTokens'), `body: formBody(args.body),`)
  assertStringIncludes(
    await toFile('patchApiDatabasesDatabaseIdName'),
    `body: jsonBody(args.body, 'application/merge-patch+json'),`,
  )
})

Deno.test('a body that the document gives no schema is sent: any value as JSON, an object of any values as a form', async () => {
  const ping = await toFile('createApiDatabasesDatabaseIdPing')
  const loose = run({
    document: {
      ...sdkDocument,
      paths: {
        '/poke': {
          post: {
            requestBody: { required: true, content: { 'application/x-www-form-urlencoded': {} } },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    },
  })

  assertStringIncludes(
    ping,
    `export type CreateApiDatabasesDatabaseIdPingRequestArgs = { path: { database_id: string }; body?: unknown }`,
  )
  assertStringIncludes(ping, `body: jsonBody(args.body),`)
  assertStringIncludes(
    await toFormatted(loose.artifacts['src/sdk/createApiPoke.generated.ts']),
    `export type CreateApiPokeRequestArgs = { body: Record<string, unknown> }`,
  )
})

Deno.test('with several media types the JSON one is sent, also when it is not the first', async () => {
  const refresh = await toFile('createApiTokensRefresh')

  assertStringIncludes(refresh, `body: { json_token?: string | undefined }`)
  assertStringIncludes(refresh, `body: jsonBody(args.body),`)
})

Deno.test('a response the document names is read with the model of that name', async () => {
  assertEquals(
    await toFile('getApiDatabasesDatabaseId'),
    `import { type ApiClient, type ApiRequest, buildRequest, readJson, segment, sendRequest } from '@/sdk/lib/request.ts'
import { api } from '@/sdk/api.generated.ts'
import { database } from '@/types/Database.generated.ts'

export type GetApiDatabasesDatabaseIdRequestArgs = { path: { database_id: string } }

export const getApiDatabasesDatabaseIdRequest = (args: GetApiDatabasesDatabaseIdRequestArgs): ApiRequest => ({
  method: 'GET',
  path: \`/databases/\${segment('database_id', args.path.database_id)}\`,

  security: [[api.auth.bearerAuth]],
})

export const getApiDatabasesDatabaseId = async (client: ApiClient, args: GetApiDatabasesDatabaseIdRequestArgs) => {
  const response = await sendRequest(buildRequest(client, getApiDatabasesDatabaseIdRequest(args)))

  return database.parse(await readJson(response))
}
`,
  )
})

Deno.test('query and header parameters keep their style, and an inline response has a schema beside the function', async () => {
  const file = await toFile('getApiDatabases')

  assertStringIncludes(file, `query: [joined('tag', args.query.tag), exploded('page', args.query.page)],`)
  assertStringIncludes(file, `headers: [header('X-Trace-Id', args.headers['X-Trace-Id'])],`)
  assertStringIncludes(file, `export const getApiDatabasesResponse = z.object({ result: z.array(database) })`)
  assertStringIncludes(file, `return getApiDatabasesResponse.parse(await readJson(response))`)
})

Deno.test('security lists each alternative that the API can meet, in order', async () => {
  // `digest` has no way in from the environment, so its alternative is left out. The empty one sends no credentials.
  assertStringIncludes(await toFile('getApiDatabases'), `security: [[api.auth.keyA, api.auth.keyB], []],`)
  assertStringIncludes(await toFile('getApiDatabasesDatabaseId'), `security: [[api.auth.bearerAuth]],`)
  assertStringIncludes(await toFile('getApiHealth'), `security: [],`)
})

Deno.test('a required body and an optional body are both the property body of args', async () => {
  const create = await toFile('createApiDatabases')
  const labels = await toFile('updateApiDatabasesDatabaseIdLabels')

  assertStringIncludes(create, `export type CreateApiDatabasesRequestArgs = { body: NewDatabase }`)
  assertStringIncludes(create, `body: jsonBody(args.body),`)
  assertStringIncludes(create, `await readNothing(response)`)
  assertStringIncludes(labels, `body?: ({ color?: string | undefined }) | undefined`)
  assertStringIncludes(labels, `body: jsonBody(args.body),`)
})

Deno.test('path, query and body values with one name stay apart', async () => {
  const rows = await toFile('createApiDatabasesDatabaseIdRows')

  assertStringIncludes(
    rows,
    `export type CreateApiDatabasesDatabaseIdRowsRequestArgs = {
  path: { database_id: string }
  query: { database_id?: string | undefined; body?: string | undefined }
  body: NewDatabase
}`,
  )
  assertStringIncludes(rows, `path: \`/databases/\${segment('database_id', args.path.database_id)}/rows\`,`)
  assertStringIncludes(
    rows,
    `query: [exploded('database_id', args.query.database_id), exploded('body', args.query.body)],`,
  )
  assertStringIncludes(rows, `body: jsonBody(args.body),`)
})

Deno.test('a header parameter named Authorization, Content-Type or Accept is left out, as OpenAPI says', async () => {
  const rows = await toFile('createApiDatabasesDatabaseIdRows')

  assertEquals(rows.includes('headers'), false)
  assertEquals(rows.toLowerCase().includes(`'authorization'`), false)
  assertEquals(rows.toLowerCase().includes(`'content-type'`), false)
  assertEquals(rows.toLowerCase().includes(`'accept'`), false)
})

Deno.test('an operation with no parameter and no body takes no args', async () => {
  assertEquals(
    await toFile('getApiHealth'),
    `import { type ApiClient, type ApiRequest, buildRequest, readNothing, sendRequest } from '@/sdk/lib/request.ts'

export const getApiHealthRequest = (): ApiRequest => ({
  method: 'GET',
  path: \`/health\`,

  security: [],
})

export const getApiHealth = async (client: ApiClient) => {
  const response = await sendRequest(buildRequest(client, getApiHealthRequest()))

  await readNothing(response)
}
`,
  )
})

Deno.test('api holds the base URL with its server variables filled in, and each scheme the environment can give', async () => {
  assertEquals(
    await toFormatted(artifacts['src/sdk/api.generated.ts']),
    `import type { Api } from '@/sdk/lib/request.ts'

export const api = {
  'baseUrl': 'https://api.example.com/v1',
  'envPrefix': 'FIXTURE_API',
  'auth': {
    'bearerAuth': {
      'type': 'bearer',
      'env': 'FIXTURE_API_TOKEN',
    },
    'keyA': {
      'type': 'apiKey',
      'in': 'header',
      'name': 'X-Key-A',
      'env': 'FIXTURE_API_KEY_A',
    },
    'keyB': {
      'type': 'apiKey',
      'in': 'query',
      'name': 'key_b',
      'env': 'FIXTURE_API_KEY_B',
    },
  },
} satisfies Api
`,
  )
})

Deno.test('the envPrefix setting replaces the prefix from the title', () => {
  const prefixed = run({ document: sdkDocument, enrichments: { _generator: { envPrefix: 'ACME' } } })

  assertStringIncludes(prefixed.artifacts['src/sdk/api.generated.ts'], `"env": "ACME_TOKEN"`)
  assertStringIncludes(prefixed.artifacts['src/sdk/api.generated.ts'], `"env": "ACME_KEY_A"`)
})

Deno.test('a parameter of a readOnly type is in the args: readOnly is for a property of a body, and a parameter is always sent', () => {
  const receipts = run({
    document: {
      openapi: '3.0.3',
      info: { title: 'Fixture API', version: '1.0.0' },
      servers: [{ url: 'https://api.example.com' }],
      // As in Cloudflare's document: the shared identifier type is readOnly, and a path parameter uses it.
      components: { schemas: { Identifier: { type: 'string', maxLength: 32, readOnly: true } } },
      paths: {
        '/accounts/{account_id}/receipts': {
          get: {
            parameters: [
              { name: 'account_id', in: 'path', required: true, schema: { $ref: '#/components/schemas/Identifier' } },
              { name: 'doctype', in: 'query', schema: { type: 'string' } },
            ],
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    },
  })

  assertStringIncludes(
    receipts.artifacts['src/sdk/getApiAccountsAccountIdReceipts.generated.ts'],
    `export type GetApiAccountsAccountIdReceiptsRequestArgs = {path: {account_id: string}, query: {doctype?: string | undefined}};`,
  )
})
