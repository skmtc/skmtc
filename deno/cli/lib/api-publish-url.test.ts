import { assertEquals, assertStringIncludes } from '@std/assert'
import { join } from '@std/path/join'
import { isPublishUrl, toUrlFilename } from '@/lib/api-publish-headless.ts'
import { withEnv } from '@/tests/mocks/env.mock.ts'
import { withCapturedExit } from '@/tests/mocks/exit.mock.ts'
import { parseApiCli } from '@/tests/mocks/api-cli.mock.ts'

const originalFetch = globalThis.fetch
const originalCwd = Deno.cwd()

type Call = { method: string; url: string; authorization?: string; body?: string }

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const URL_INPUT = 'https://petstore.example.com/specs/openapi.json'
const DOCUMENT = '{"openapi":"3.1.0"}'
const HUB = 'https://api.skmtc.dev'
const API_URL = `${HUB}/v1/apis/acme/pets`
const SOURCES_URL = `${API_URL}/sources`
const IMPORT_URL = `${HUB}/v1/apis/import`

/** The hub's `ApiSource`, as the sources route answers it. */
const apiSource = {
  id: 'src_1',
  type: 'direct_url',
  url: URL_INPUT,
  requestMethod: 'GET',
  isPrimary: true,
  refetchEnabled: true,
  lastCheckedAt: '2026-12-08T10:00:00.000Z',
  lastStatus: 'updated',
  createdAt: '2026-12-08T10:00:00.000Z'
}

/** The hub's `Api` for `@acme/pets`, with the fields the CLI reads. */
const existingApi = (visibility: 'public' | 'private'): unknown => ({ sources: [], visibility })

/** An `ImportApiResult` for `@acme/pets`. */
const imported = ({ isNewApi }: { isNewApi: boolean }): unknown => ({
  api: { owner: { handle: 'acme' }, slug: 'pets' },
  revision: {
    contentRef: '1a2b3c4d5e6f',
    htmlUrl: 'https://skmtc.dev/acme/apis/pets/revisions/1a2b3c4d5e6f'
  },
  deduped: false,
  isNewApi,
  diffsPending: false
})

const notFound = () => json({ message: 'Not found' }, 404)

const toBody = (body: BodyInit | null | undefined): string | undefined => {
  if (typeof body === 'string') return body
  if (body instanceof Uint8Array) return new TextDecoder().decode(body)
  return undefined
}

/**
 * Run the command line `args` in an empty folder with a home of its own and
 * no ambient token, `fetch` answered by `route`. Returns the run and the
 * requests it made.
 */
const runCli = async (
  args: string[],
  route: (call: Call) => Response,
  env: Record<string, string> = {}
): Promise<{ run: Awaited<ReturnType<typeof withCapturedExit>>; calls: Call[] }> => {
  const root = await Deno.realPath(await Deno.makeTempDir())
  await Deno.writeTextFile(join(root, 'openapi.json'), DOCUMENT)
  const calls: Call[] = []
  try {
    const run = await withEnv(
      {
        HOME: root,
        USERPROFILE: root,
        SKMTC_HUB_TOKEN: undefined,
        SKMTC_ENV: undefined,
        SKMTC_API_ORIGIN: undefined,
        GITHUB_ACTIONS: undefined,
        ...env
      },
      async () => {
        Deno.chdir(root)
        globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
          const call = {
            method: init?.method ?? 'GET',
            url: input.toString(),
            authorization: new Headers(init?.headers).get('authorization') ?? undefined,
            body: toBody(init?.body)
          }
          calls.push(call)
          return Promise.resolve(route(call))
        }
        return await withCapturedExit(() => parseApiCli(['api', '@acme/pets', ...args]))
      }
    )
    return { run, calls }
  } finally {
    globalThis.fetch = originalFetch
    Deno.chdir(originalCwd)
    await Deno.remove(root, { recursive: true })
  }
}

Deno.test('isPublishUrl - only an http: or https: argument is a URL', () => {
  assertEquals(isPublishUrl('https://x.test/openapi.json'), true)
  assertEquals(isPublishUrl('http://localhost:8000/openapi.yaml'), true)
  assertEquals(isPublishUrl('openapi.yaml'), false)
  assertEquals(isPublishUrl('schemas/openapi.yaml'), false)
  assertEquals(isPublishUrl('C:\\schemas\\openapi.yaml'), false)
  assertEquals(isPublishUrl('file:///tmp/openapi.yaml'), false)
  assertEquals(isPublishUrl('ftp://x.test/openapi.yaml'), false)
})

Deno.test('toUrlFilename - the decoded last path segment, else openapi with no extension', () => {
  assertEquals(toUrlFilename('https://x.test/specs/openapi.yaml?ref=main'), 'openapi.yaml')
  assertEquals(toUrlFilename('https://x.test/specs/my%20api.yaml'), 'my api.yaml')
  // No extension: the hub reads the format from the bytes, so YAML works.
  assertEquals(toUrlFilename('https://x.test/specs/'), 'openapi')
  assertEquals(toUrlFilename('https://x.test'), 'openapi')
  assertEquals(toUrlFilename('https://x.test/bad%E0%A4%A.yaml'), 'bad%E0%A4%A.yaml')
})

// --- publish <url>: the hub follows the URL ---------------------------------------

Deno.test('publish <url> - on an existing API sends the request source <url> sends', async () => {
  const publish = await runCli(['publish', URL_INPUT, '--token', 'pat-123'], () => json(apiSource))
  const source = await runCli(['source', URL_INPUT, '--token', 'pat-123'], () => json(apiSource))

  assertEquals(publish.run.exitCode, 0)
  assertStringIncludes(publish.run.stdout, `@acme/pets now follows ${URL_INPUT}`)
  assertEquals(publish.calls, [
    {
      method: 'POST',
      url: SOURCES_URL,
      authorization: 'Bearer pat-123',
      body: JSON.stringify({ url: URL_INPUT, refetchEnabled: true })
    }
  ])
  assertEquals(source.calls, publish.calls)
  assertEquals(source.run, publish.run)
})

Deno.test('publish <url> --visibility public - on a missing API imports it with owner, slug and visibility', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--visibility', 'public', '--token', 'pat-123'],
    call => (call.url === API_URL ? notFound() : json(imported({ isNewApi: true }), 201))
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'Published @acme/pets revision 1a2b3c4d5e6f')
  assertStringIncludes(run.stdout, 'created API')
  assertEquals(
    calls.map(call => [call.method, call.url]),
    [
      ['GET', API_URL],
      ['POST', IMPORT_URL]
    ]
  )
  assertEquals(calls[1].authorization, 'Bearer pat-123')
  assertEquals(JSON.parse(calls[1].body ?? ''), {
    url: URL_INPUT,
    owner: 'acme',
    slug: 'pets',
    visibility: 'public'
  })
})

Deno.test('publish <url> --visibility - an API with that visibility is followed, not imported', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--visibility', 'private', '--token', 'pat-123'],
    call => (call.url === API_URL ? json(existingApi('private')) : json(apiSource))
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, `@acme/pets now follows ${URL_INPUT}`)
  assertEquals(
    calls.map(call => [call.method, call.url]),
    [
      ['GET', API_URL],
      ['POST', SOURCES_URL]
    ]
  )
})

Deno.test('publish <url> --visibility - an API with another visibility is a conflict and sets no source', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--visibility', 'private', '--token', 'pat-123', '--json'],
    call => (call.url === API_URL ? json(existingApi('public')) : json(apiSource))
  )

  assertEquals(run.exitCode, 1)
  const result = JSON.parse(run.stdout)
  assertEquals(result.code, 'conflict')
  assertEquals(
    result.message,
    '@acme/pets is public, not private. The source was not set. Drop --visibility, or pass --visibility public.'
  )
  assertEquals(
    calls.map(call => [call.method, call.url]),
    [['GET', API_URL]]
  )
})

Deno.test('publish <url> --visibility - an API answer with no visibility is a conflict and sets no source', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--visibility', 'private', '--token', 'pat-123', '--json'],
    call => (call.url === API_URL ? json({ sources: [] }) : json(apiSource))
  )

  assertEquals(run.exitCode, 1)
  assertEquals(JSON.parse(run.stdout).code, 'conflict')
  assertEquals(
    calls.map(call => call.url),
    [API_URL]
  )
})

for (const form of [['publish'], ['source'], ['source', 'set']]) {
  Deno.test(`${form.join(' ')} <url> - a missing API without --visibility names the publish command that creates it`, async () => {
    const { run, calls } = await runCli([...form, URL_INPUT, '--token', 'pat-123'], notFound)

    assertEquals(run.exitCode, 1)
    assertStringIncludes(
      run.stderr,
      'API @acme/pets not found, or you cannot see it. Check the name, or create it with `skmtc api @acme/pets publish <url> --visibility public|private`.'
    )
    assertEquals(
      calls.map(call => call.url),
      [SOURCES_URL]
    )
  })
}

Deno.test('publish <url> --visibility - an import the token may not make names write:catalog', async () => {
  const { run } = await runCli(
    ['publish', URL_INPUT, '--visibility', 'public', '--token', 'pat-123'],
    call => (call.url === API_URL ? notFound() : json({ message: 'Forbidden' }, 403))
  )

  assertEquals(run.exitCode, 1)
  assertStringIncludes(run.stderr, 'The token needs the write:catalog scope')
})

Deno.test('publish <url> - with no token exits 2 and sends no request', async () => {
  const { run, calls } = await runCli(['publish', URL_INPUT], () => json(apiSource))

  assertEquals(run.exitCode, 2)
  assertStringIncludes(run.stderr, '`skmtc login`')
  assertEquals(calls, [])
})

Deno.test('publish <url> - in GitHub Actions with no token says a linked repository token cannot set a live source', async () => {
  const { run, calls } = await runCli(['publish', URL_INPUT], () => json(apiSource), {
    GITHUB_ACTIONS: 'true'
  })

  assertEquals(run.exitCode, 2)
  assertStringIncludes(run.stderr, 'a linked repository token cannot set a live source')
  assertEquals(calls, [])
})

// --- publish <url> --no-refetch: the CLI downloads and uploads ----------------------

Deno.test('publish <url> --no-refetch - downloads the URL and uploads it with originUrl, never the sources route', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--no-refetch', '--token', 'pat-123'],
    call => (call.url === URL_INPUT ? new Response(DOCUMENT) : json(imported({ isNewApi: false })))
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'Published @acme/pets revision 1a2b3c4d5e6f')
  const query = new URLSearchParams([
    ['filename', 'openapi.json'],
    ['originUrl', URL_INPUT]
  ])
  assertEquals(calls, [
    { method: 'GET', url: URL_INPUT, authorization: undefined, body: undefined },
    {
      method: 'POST',
      url: `${HUB}/v1/apis/acme/pets/revisions?${query}`,
      authorization: 'Bearer pat-123',
      body: DOCUMENT
    }
  ])
})

Deno.test('publish <url> --no-refetch --visibility - creates the API from the download as for a file', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--no-refetch', '--visibility', 'private', '--token', 'pat-123'],
    call => (call.url === URL_INPUT ? new Response(DOCUMENT) : json(imported({ isNewApi: true })))
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'created API')
  const upload = new URL(calls[1].url)
  assertEquals(upload.pathname, '/v1/apis/publish')
  assertEquals(upload.searchParams.get('visibility'), 'private')
  assertEquals(upload.searchParams.get('originUrl'), URL_INPUT)
  assertEquals(calls[1].body, DOCUMENT)
})

Deno.test('publish <url> --no-refetch - a URL that fails to download exits 1, names the URL and the status, and sends nothing to the hub', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--no-refetch', '--token', 'pat-123'],
    () => new Response('gone', { status: 404 })
  )

  assertEquals(run.exitCode, 1)
  assertStringIncludes(run.stderr, '(url-unreadable, 404)')
  assertStringIncludes(run.stderr, `cannot download "${URL_INPUT}": the server answered 404`)
  assertEquals(
    calls.map(call => call.url),
    [URL_INPUT]
  )
})

Deno.test('publish <url> --no-refetch - a download that cannot connect exits 1 and names the URL', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--no-refetch', '--token', 'pat-123', '--json'],
    () => {
      throw new TypeError('connection refused')
    }
  )

  assertEquals(run.exitCode, 1)
  const result = JSON.parse(run.stdout)
  assertEquals(result.code, 'url-unreadable')
  assertEquals(result.message, `cannot download "${URL_INPUT}": connection refused`)
  assertEquals(calls.length, 1)
})

// --- usage errors -------------------------------------------------------------------

Deno.test('publish <file> --no-refetch - is a usage error, exit 2, and sends no request', async () => {
  const { run, calls } = await runCli(
    ['publish', 'openapi.json', '--no-refetch', '--token', 'pat-123'],
    () => json(imported({ isNewApi: false }))
  )

  assertEquals(run.exitCode, 2)
  assertStringIncludes(run.stderr, '--no-refetch needs a URL')
  assertEquals(calls, [])
})

for (const form of [
  ['source', 'openapi.json'],
  ['source', 'set', 'openapi.json']
]) {
  Deno.test(`${form.join(' ')} - the hidden alias refuses a file, exit 2, and sends no request`, async () => {
    const { run, calls } = await runCli([...form, '--token', 'pat-123'], () =>
      json(imported({ isNewApi: false }))
    )

    assertEquals(run.exitCode, 2)
    assertStringIncludes(run.stderr, '"openapi.json" is not an http(s) URL')
    assertEquals(calls, [])
  })
}

Deno.test('publish <url> --origin-url - is a usage error, exit 2, and sends no request', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--origin-url', 'https://other.test/x.json', '--token', 'pat-123'],
    () => json(apiSource)
  )

  assertEquals(run.exitCode, 2)
  assertStringIncludes(run.stderr, '--origin-url is for a file')
  assertEquals(calls, [])
})
