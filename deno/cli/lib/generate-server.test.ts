import { assertEquals, assertRejects } from '@std/assert'
import { withEnv } from '@/tests/mocks/env.mock.ts'
import { writeStoredAuth } from '@/lib/hub-token.ts'
import { generateWithServer } from '@/lib/generate-server.ts'
import type { LogLine } from '@skmtc/core/LogLine'

const originalFetch = globalThis.fetch

const okJson = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })

Deno.test('generateWithServer POSTs to {url}/artifacts with protocol + schema + settings + auth', async () => {
  Deno.env.set('SKMTC_HUB_TOKEN', 'pat-123')
  let capturedUrl = ''
  let capturedInit: RequestInit | undefined
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    capturedUrl = String(input)
    capturedInit = init
    return Promise.resolve(
      okJson({ artifacts: { 'src/Foo.ts': 'export const Foo = 1' }, manifest: { files: [] } })
    )
  }

  try {
    const result = await generateWithServer({
      // trailing slash should be trimmed before appending /artifacts
      stackUrl: 'https://api.skmtc.dev/v1/stacks/ada/react-stack/servers/3.0.1/',
      schemaContents: '{"openapi":"3.0.0"}',
      fileType: 'json',
      clientSettings: { basePath: 'src' }
    })

    assertEquals(
      capturedUrl,
      'https://api.skmtc.dev/v1/stacks/ada/react-stack/servers/3.0.1/artifacts'
    )
    assertEquals(capturedInit?.method, 'POST')
    const headers = capturedInit?.headers as Record<string, string>
    assertEquals(headers.authorization, 'Bearer pat-123')
    assertEquals(headers['content-type'], 'application/json')

    const body = JSON.parse(String(capturedInit?.body))
    assertEquals(body.protocol, 'oas')
    assertEquals(body.schema, '{"openapi":"3.0.0"}')
    assertEquals(body.clientSettings.basePath, 'src')
    // A server from 0.6.0 makes the sidecars and the generation map only on
    // request, and the CLI writes both.
    assertEquals(body.attribution, true)

    assertEquals(result.artifacts['src/Foo.ts'], 'export const Foo = 1')
  } finally {
    globalThis.fetch = originalFetch
    Deno.env.delete('SKMTC_HUB_TOKEN')
  }
})

Deno.test('generateWithServer returns the server logs only when they are log lines', async () => {
  const logs: LogLine[] = [{ seq: 0, level: 'ERROR', trail: 't:s', message: 'boom', time: 1 }]
  const responses = [
    { artifacts: {}, manifest: { files: {} }, logs },
    { artifacts: {}, manifest: { files: {} }, logs: 'not an array' },
    { artifacts: {}, manifest: { files: {} } }
  ]
  const results: (LogLine[] | undefined)[] = []

  try {
    for (const response of responses) {
      globalThis.fetch = (): Promise<Response> => Promise.resolve(okJson(response))
      const result = await generateWithServer({
        stackUrl: 'https://api.test/s',
        schemaContents: '{}',
        fileType: 'json',
        clientSettings: undefined
      })
      results.push(result.logs)
    }

    assertEquals(results, [logs, undefined, undefined])
  } finally {
    globalThis.fetch = originalFetch
  }
})

Deno.test('generateWithServer keeps a line whose issue type this core does not know', async () => {
  // A server on a newer core can send an issue type added since this core.
  const logs: LogLine[] = [
    {
      seq: 0,
      level: 'ERROR',
      message: 'NEW_ISSUE at #/paths: new',
      issue: { type: 'NEW_ISSUE', level: 'error', location: 't:s:parse:paths' },
      time: 1
    },
    { seq: 1, level: 'ERROR', trail: 't:s', message: 'boom', time: 2 }
  ]

  try {
    globalThis.fetch = (): Promise<Response> =>
      Promise.resolve(okJson({ artifacts: {}, manifest: { files: {} }, logs }))
    const result = await generateWithServer({
      stackUrl: 'https://api.test/s',
      schemaContents: '{}',
      fileType: 'json',
      clientSettings: undefined
    })

    assertEquals(result.logs, logs)
  } finally {
    globalThis.fetch = originalFetch
  }
})

Deno.test('generateWithServer maps yaml fileType to the oas protocol', async () => {
  let protocol = ''
  globalThis.fetch = (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    protocol = JSON.parse(String(init?.body)).protocol
    return Promise.resolve(okJson({ artifacts: {}, manifest: { files: [] } }))
  }
  try {
    await generateWithServer({
      stackUrl: 'https://api.test/s',
      schemaContents: 'openapi: 3.0.0',
      fileType: 'yaml',
      clientSettings: undefined
    })
    assertEquals(protocol, 'oas')
  } finally {
    globalThis.fetch = originalFetch
  }
})

Deno.test('generateWithServer preserves a query string (e.g. ?preview=true) on the endpoint', async () => {
  let capturedUrl = ''
  globalThis.fetch = (input: RequestInfo | URL): Promise<Response> => {
    capturedUrl = String(input)
    return Promise.resolve(okJson({ artifacts: {}, manifest: { files: {} } }))
  }
  try {
    await generateWithServer({
      stackUrl: 'https://api.test/v1/stacks/ada/s/servers/1.0.0?preview=true',
      schemaContents: '{}',
      fileType: 'json',
      clientSettings: undefined
    })
    assertEquals(
      capturedUrl,
      'https://api.test/v1/stacks/ada/s/servers/1.0.0/artifacts?preview=true'
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

Deno.test('generateWithServer throws on a non-2xx response', async () => {
  globalThis.fetch = (): Promise<Response> => Promise.resolve(new Response('boom', { status: 404 }))
  try {
    await assertRejects(
      () =>
        generateWithServer({
          stackUrl: 'https://api.test/s',
          schemaContents: '{}',
          fileType: 'json',
          clientSettings: undefined
        }),
      Error,
      '404'
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

Deno.test('generateWithServer throws on an unexpected response shape', async () => {
  globalThis.fetch = (): Promise<Response> =>
    Promise.resolve(okJson({ artifacts: 'not-an-object' }))
  try {
    await assertRejects(
      () =>
        generateWithServer({
          stackUrl: 'https://api.test/s',
          schemaContents: '{}',
          fileType: 'json',
          clientSettings: undefined
        }),
      Error,
      'unexpected response shape'
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

/** Capture the authorization header of the one generate request. */
const captureAuthorization = () => {
  const seen: { authorization?: string; urls: string[] } = { urls: [] }
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    seen.urls.push(String(input))
    if (String(input).includes('/oauth2/token')) {
      return Promise.reject(new TypeError('offline'))
    }
    const headers = new Headers(init?.headers)
    seen.authorization = headers.get('authorization') ?? undefined
    return Promise.resolve(okJson({ artifacts: {}, manifest: { files: {} } }))
  }
  return seen
}

// A token belongs to one environment. A client.json can name any host, so
// the token goes only to its own environment's API.
Deno.test('generateWithServer - never sends the token to a host outside its environment', async () => {
  const seen = captureAuthorization()
  try {
    await withEnv({ SKMTC_HUB_TOKEN: 'pat-123', SKMTC_ENV: 'local' }, async () => {
      await generateWithServer({
        stackUrl: 'https://api.skmtc.dev/v1/stacks/ada/s/servers/1.0',
        schemaContents: '{}',
        fileType: 'json',
        clientSettings: undefined
      })
    })
    assertEquals(seen.authorization, undefined)
  } finally {
    globalThis.fetch = originalFetch
  }
})

// A public stack needs no token, so a stored sign-in that cannot be
// refreshed must not stop the generate.
Deno.test('generateWithServer - generates without a token when the refresh fails', async () => {
  const home = Deno.makeTempDirSync({ prefix: 'skmtc-generate-server-test-' })
  const seen = captureAuthorization()
  try {
    await withEnv({ HOME: home, SKMTC_HUB_TOKEN: undefined, SKMTC_ENV: undefined }, async () => {
      writeStoredAuth({ env: 'local', token: 'access-1', refreshToken: 'r1', expiresAt: 0 })
      await generateWithServer({
        stackUrl: 'https://api.skmtc.co.uk/v1/stacks/ada/s/servers/1.0',
        schemaContents: '{}',
        fileType: 'json',
        clientSettings: undefined
      })
    })
    assertEquals(seen.urls, [
      'https://skmtc.co.uk/api/auth/oauth2/token',
      'https://api.skmtc.co.uk/v1/stacks/ada/s/servers/1.0/artifacts'
    ])
    assertEquals(seen.authorization, undefined)
  } finally {
    globalThis.fetch = originalFetch
    Deno.removeSync(home, { recursive: true })
  }
})

Deno.test('generateWithServer - a host that is no hub API gets no token and causes no refresh', async () => {
  const home = Deno.makeTempDirSync({ prefix: 'skmtc-generate-server-test-' })
  const seen = captureAuthorization()
  try {
    await withEnv({ HOME: home, SKMTC_HUB_TOKEN: undefined, SKMTC_ENV: undefined }, async () => {
      writeStoredAuth({ env: 'local', token: 'access-1', refreshToken: 'r1', expiresAt: 0 })
      await generateWithServer({
        stackUrl: 'https://stacks.example.com/v1/stacks/ada/s/servers/1.0',
        schemaContents: '{}',
        fileType: 'json',
        clientSettings: undefined
      })
    })
    assertEquals(seen.urls, ['https://stacks.example.com/v1/stacks/ada/s/servers/1.0/artifacts'])
    assertEquals(seen.authorization, undefined)
  } finally {
    globalThis.fetch = originalFetch
    Deno.removeSync(home, { recursive: true })
  }
})

/** Generate against `stackUrl` with `env` set, and return what the fetch stub saw. */
const generateAt = async (stackUrl: string, env: Record<string, string | undefined>) => {
  const seen = captureAuthorization()
  try {
    await withEnv(env, () =>
      generateWithServer({
        stackUrl,
        schemaContents: '{}',
        fileType: 'json',
        clientSettings: undefined
      })
    )
  } finally {
    globalThis.fetch = originalFetch
  }
  return seen
}

const PRODUCTION_TOKEN = { SKMTC_HUB_TOKEN: 'pat-123', SKMTC_ENV: 'production' }

Deno.test('generateWithServer - sends a production token to a stack server address', async () => {
  for (const stackUrl of [
    'https://ada.skmtc.app/s',
    'https://old-ada.skmtc.app/s'
  ]) {
    const seen = await generateAt(stackUrl, PRODUCTION_TOKEN)
    assertEquals(seen.authorization, 'Bearer pat-123', stackUrl)
    assertEquals(seen.urls, [`${stackUrl}/artifacts`])
  }
})

Deno.test('generateWithServer - sends no token of another environment to a stack server address', async () => {
  const seen = await generateAt('https://ada.skmtc.app/s', {
    SKMTC_HUB_TOKEN: 'pat-123',
    SKMTC_ENV: 'local'
  })
  assertEquals(seen.authorization, undefined)
})

Deno.test('generateWithServer - generates at a stack server address with no token', async () => {
  const home = await Deno.makeTempDir()
  try {
    const seen = await generateAt('https://ada.skmtc.app/s', {
      HOME: home,
      SKMTC_HUB_TOKEN: undefined,
      SKMTC_ENV: undefined
    })
    assertEquals(seen.authorization, undefined)
    assertEquals(seen.urls, ['https://ada.skmtc.app/s/artifacts'])
  } finally {
    await Deno.remove(home, { recursive: true })
  }
})

Deno.test('generateWithServer - sends no token to a host that only looks like a stack server address', async () => {
  for (const stackUrl of [
    'https://ada.skmtc.app.evil.test/s',
    'https://evilskmtc.app/s',
    'https://www.ada.skmtc.app/s',
    'https://skmtc.app/s',
    'http://ada.skmtc.app/s',
    'https://ada.skmtc.app:8443/s',
    'https://stacks.skmtc.dev/ada/s'
  ]) {
    const seen = await generateAt(stackUrl, PRODUCTION_TOKEN)
    assertEquals(seen.authorization, undefined, stackUrl)
  }
})

Deno.test('generateWithServer - sends no token to a URL with a user name', async () => {
  for (const stackUrl of [
    'https://ada@ada.skmtc.app/s',
    'https://ada:pw@ada.skmtc.app/s'
  ]) {
    const seen = await generateAt(stackUrl, PRODUCTION_TOKEN)
    assertEquals(seen.authorization, undefined, stackUrl)
  }
})

Deno.test('generateWithServer - gives the format warnings of the server, and none from a server that did not format', async () => {
  const generateFrom = async (extra: Record<string, unknown>) => {
    globalThis.fetch = () => Promise.resolve(okJson({ artifacts: {}, manifest: { files: {} }, ...extra }))
    try {
      return await generateWithServer({
        stackUrl: 'https://stack.example.com',
        schemaContents: '{}',
        fileType: 'json',
        clientSettings: undefined
      })
    } finally {
      globalThis.fetch = originalFetch
    }
  }

  const formatted = await generateFrom({ formatWarnings: [{ path: 'a.go', message: 'bad' }] })
  const raw = await generateFrom({})

  assertEquals(formatted.formatWarnings, [{ path: 'a.go', message: 'bad' }])
  assertEquals(raw.formatWarnings, undefined)
})
