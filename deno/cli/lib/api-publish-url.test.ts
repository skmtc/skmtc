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
const UPLOADS_URL = `${HUB}/v1/apis/publish/uploads?filename=openapi.json`
const UPLOAD_URL = `${HUB}/v1/apis/publish/uploads/token-1`
const FROM_UPLOAD_URL = `${HUB}/v1/apis/publish/from-upload`

/** The three requests that send a file and publish it, in order. */
const UPLOAD_STEPS = [
  ['POST', UPLOADS_URL],
  ['POST', UPLOAD_URL],
  ['POST', FROM_UPLOAD_URL]
]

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

/** The answer of step 1 or step 2 of a schema upload. Nothing for any other call. */
const uploadResponse = (url: string): Response | undefined => {
  if (url === UPLOAD_URL) return json({ uploadId: 'upload-1', message: 'stored' }, 201)
  if (url === UPLOADS_URL) {
    return json(
      { uploadId: 'upload-1', uploadUrl: UPLOAD_URL, expiresAt: '2027-01-01T00:00:00Z' },
      201
    )
  }
  return undefined
}

/** `route`, with the two upload steps answered before it. */
const withUpload =
  (route: (call: Call) => Response) =>
  (call: Call): Response =>
    uploadResponse(call.url) ?? route(call)

/** The JSON body of each publish of an upload, in order. */
const toPublishBodies = (calls: Call[]): unknown[] =>
  calls.filter(call => call.url === FROM_UPLOAD_URL).map(call => JSON.parse(call.body ?? '{}'))

/** A publish in revision mode finds no API: only publish mode creates it. */
const missingApiRoute = withUpload(call => {
  if (call.url === URL_INPUT) return new Response(DOCUMENT)
  if (call.url !== FROM_UPLOAD_URL) return notFound()
  return JSON.parse(call.body ?? '{}').mode === 'revision'
    ? notFound()
    : json(imported({ isNewApi: true }), 201)
})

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

Deno.test('publish <url> --public - on a missing API imports it with owner, slug and public', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--public', '--token', 'pat-123'],
    call => (call.url === API_URL ? notFound() : json(imported({ isNewApi: true }), 201))
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'Published @acme/pets revision 1a2b3c4d5e6f')
  assertStringIncludes(run.stdout, 'created API @acme/pets (public)')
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

Deno.test('publish <url> --private - an API with that visibility is followed: no PATCH, no import', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--private', '--token', 'pat-123'],
    call => (call.url === API_URL ? json(existingApi('private')) : json(apiSource))
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, `@acme/pets now follows ${URL_INPUT}`)
  assertEquals(run.stdout.includes('made '), false)
  assertEquals(
    calls.map(call => [call.method, call.url]),
    [
      ['GET', API_URL],
      ['POST', SOURCES_URL]
    ]
  )
})

/** An existing public API: the GET says so, the PATCH and every other route succeed. */
const publicApiRoute = (call: Call): Response => {
  if (call.url === API_URL) return json(call.method === 'GET' ? existingApi('public') : {})
  if (call.url === SOURCES_URL) return json(apiSource)
  return json(imported({ isNewApi: false }))
}

for (const flags of [['--private'], ['--visibility', 'private']]) {
  Deno.test(`publish <url> ${flags.join(' ')} - on a public API sends the PATCH before the sources call and prints the change`, async () => {
    const { run, calls } = await runCli(
      ['publish', URL_INPUT, ...flags, '--token', 'pat-123'],
      publicApiRoute
    )

    assertEquals(run.exitCode, 0)
    assertStringIncludes(run.stdout, `@acme/pets now follows ${URL_INPUT}`)
    assertStringIncludes(run.stdout, 'made private (was public)')
    assertEquals(
      calls.map(call => [call.method, call.url]),
      [
        ['GET', API_URL],
        ['PATCH', API_URL],
        ['POST', SOURCES_URL]
      ]
    )
    assertEquals(calls[1].authorization, 'Bearer pat-123')
    assertEquals(JSON.parse(calls[1].body ?? ''), { visibility: 'private' })
  })

  Deno.test(`publish <file> ${flags.join(' ')} - on a public API sends the PATCH before the publish and prints the change`, async () => {
    const { run, calls } = await runCli(
      ['publish', 'openapi.json', ...flags, '--token', 'pat-123'],
      withUpload(publicApiRoute)
    )

    assertEquals(run.exitCode, 0)
    assertStringIncludes(run.stdout, 'made private (was public)')
    // The PATCH comes before the file is sent and before the publish, so no
    // revision of a public API is made first.
    assertEquals(
      calls.map(call => [call.method, call.url]),
      [
        ['GET', API_URL],
        ['PATCH', API_URL],
        ['POST', UPLOADS_URL],
        ['POST', UPLOAD_URL],
        ['POST', FROM_UPLOAD_URL]
      ]
    )
    assertEquals(JSON.parse(calls[1].body ?? ''), { visibility: 'private' })
    // Revision mode with no visibility: the PATCH made the change already.
    assertEquals(toPublishBodies(calls), [
      { uploadId: 'upload-1', owner: 'acme', slug: 'pets', mode: 'revision' }
    ])
  })
}

Deno.test('publish <url> --private - an API answer with no visibility gets the PATCH', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--private', '--token', 'pat-123', '--json'],
    call => (call.url === SOURCES_URL ? json(apiSource) : json({ sources: [] }))
  )

  assertEquals(run.exitCode, 0)
  assertEquals(JSON.parse(run.stdout).visibility, { type: 'changed', from: null, to: 'private' })
  assertEquals(
    calls.map(call => call.method),
    ['GET', 'PATCH', 'POST']
  )
})

for (const input of [URL_INPUT, 'openapi.json']) {
  Deno.test(`publish ${input} --private - a PATCH the hub refuses stops before the publish and names the status`, async () => {
    const { run, calls } = await runCli(
      ['publish', input, '--private', '--token', 'pat-123'],
      withUpload(call =>
        call.method === 'PATCH'
          ? json({ message: 'Only the owner can change the visibility.' }, 403)
          : publicApiRoute(call)
      )
    )

    assertEquals(run.exitCode, 1)
    assertStringIncludes(run.stderr, 'Publish failed (forbidden, 403)')
    assertStringIncludes(
      run.stderr,
      '@acme/pets was not made private, and nothing was published. Only the owner can change the visibility.'
    )
    // The PATCH is the last request: no sources call, and no document goes
    // to the hub for a change that it refused.
    assertEquals(
      calls.map(call => [call.method, call.url]),
      [
        ['GET', API_URL],
        ['PATCH', API_URL]
      ]
    )
  })
}

for (const { input, sent, publish, bodies } of [
  { input: URL_INPUT, sent: [], publish: SOURCES_URL, bodies: [] },
  {
    input: 'openapi.json',
    sent: [
      ['POST', UPLOADS_URL],
      ['POST', UPLOAD_URL]
    ],
    publish: FROM_UPLOAD_URL,
    bodies: [{ uploadId: 'upload-1', owner: 'acme', slug: 'pets', mode: 'revision' }]
  }
]) {
  Deno.test(`publish ${input} --private - a 404 after the PATCH creates nothing and still prints the change`, async () => {
    const { run, calls } = await runCli(
      ['publish', input, '--private', '--token', 'pat-123'],
      withUpload(call => (call.url === API_URL ? publicApiRoute(call) : notFound()))
    )

    assertEquals(run.exitCode, 1)
    assertStringIncludes(run.stderr, 'Publish failed (not-found, 404)')
    assertStringIncludes(run.stderr, 'made private (was public)')
    // One publish only: a second one, in publish mode, would create the API.
    assertEquals(
      calls.map(call => [call.method, call.url]),
      [['GET', API_URL], ['PATCH', API_URL], ...sent, ['POST', publish]]
    )
    assertEquals(toPublishBodies(calls), bodies)
  })
}

// --- no flag: an existing API is left as it is, a missing one is created private ----

Deno.test('publish <file> - on an existing API publishes the upload in revision mode: no GET, no PATCH', async () => {
  const { run, calls } = await runCli(
    ['publish', 'openapi.json', '--token', 'pat-123'],
    withUpload(() => json(imported({ isNewApi: false })))
  )

  assertEquals(run.exitCode, 0)
  assertEquals(
    calls.map(call => [call.method, call.url]),
    UPLOAD_STEPS
  )
  // The upload URL is the credential: the token goes to the hub's two routes only.
  assertEquals(
    calls.map(call => call.authorization),
    ['Bearer pat-123', undefined, 'Bearer pat-123']
  )
  assertEquals(calls[1].body, DOCUMENT)
  // No visibility: revision mode creates nothing and changes nothing.
  assertEquals(toPublishBodies(calls), [
    { uploadId: 'upload-1', owner: 'acme', slug: 'pets', mode: 'revision' }
  ])
})

Deno.test('publish <file> - on a missing API creates it private and names it', async () => {
  const { run, calls } = await runCli(
    ['publish', 'openapi.json', '--token', 'pat-123'],
    missingApiRoute
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'created API @acme/pets (private)')
  // The file is sent once: the create publishes the same upload again.
  assertEquals(
    calls.map(call => [call.method, call.url]),
    [...UPLOAD_STEPS, ['POST', FROM_UPLOAD_URL]]
  )
  assertEquals(calls[1].body, DOCUMENT)
  assertEquals(toPublishBodies(calls), [
    { uploadId: 'upload-1', owner: 'acme', slug: 'pets', mode: 'revision' },
    { uploadId: 'upload-1', owner: 'acme', slug: 'pets', mode: 'publish', visibility: 'private' }
  ])
})

Deno.test('publish <file> --public - on a missing API creates it public', async () => {
  const { run, calls } = await runCli(
    ['publish', 'openapi.json', '--public', '--token', 'pat-123'],
    withUpload(call =>
      call.url === API_URL ? notFound() : json(imported({ isNewApi: true }), 201)
    )
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'created API @acme/pets (public)')
  assertEquals(
    calls.map(call => [call.method, call.url]),
    [
      ['GET', API_URL],
      ['POST', UPLOADS_URL],
      ['POST', UPLOAD_URL],
      ['POST', FROM_UPLOAD_URL]
    ]
  )
  // The GET found no API, so the one publish is the create: no revision mode first.
  assertEquals(toPublishBodies(calls), [
    { uploadId: 'upload-1', owner: 'acme', slug: 'pets', mode: 'publish', visibility: 'public' }
  ])
})

for (const form of [['publish'], ['source'], ['source', 'set']]) {
  Deno.test(`${form.join(' ')} <url> - a missing API is imported private`, async () => {
    const { run, calls } = await runCli([...form, URL_INPUT, '--token', 'pat-123'], call =>
      call.url === SOURCES_URL ? notFound() : json(imported({ isNewApi: true }), 201)
    )

    assertEquals(run.exitCode, 0)
    assertStringIncludes(run.stdout, 'created API @acme/pets (private)')
    assertEquals(
      calls.map(call => [call.method, call.url]),
      [
        ['POST', SOURCES_URL],
        ['POST', IMPORT_URL]
      ]
    )
    assertEquals(JSON.parse(calls[1].body ?? '').visibility, 'private')
  })
}

Deno.test('publish --public --private - is a usage error, exit 2, and sends no request', async () => {
  for (const { flags, named } of [
    { flags: ['--public', '--private'], named: '--public and --private' },
    { flags: ['--visibility', 'public', '--private'], named: '--private and --visibility public' }
  ]) {
    const { run, calls } = await runCli(
      ['publish', 'openapi.json', ...flags, '--token', 'pat-123'],
      () => json(imported({ isNewApi: false }))
    )

    assertEquals(run.exitCode, 2)
    assertStringIncludes(
      run.stderr,
      `${named} name different visibilities: pass --public or --private, not both`
    )
    assertEquals(calls, [])
  }
})

Deno.test('publish <url> --public - an import the token may not make names write:catalog', async () => {
  const { run } = await runCli(
    ['publish', URL_INPUT, '--public', '--token', 'pat-123'],
    call => (call.url === API_URL ? notFound() : json({ message: 'Forbidden' }, 403))
  )

  assertEquals(run.exitCode, 1)
  assertStringIncludes(run.stderr, 'The token needs the write:catalog scope')
})

/** An `ImportApiResult` for the API `slug` of `acme`. */
const importedAs = (
  slug: string,
  { isNewApi, deduped }: { isNewApi: boolean; deduped: boolean }
): unknown => ({
  api: { owner: { handle: 'acme' }, slug },
  revision: {
    contentRef: '1a2b3c4d5e6f',
    htmlUrl: `https://skmtc.dev/acme/apis/${slug}/revisions/1a2b3c4d5e6f`
  },
  deduped,
  isNewApi,
  diffsPending: false
})

/** `@acme/pets` is missing, and the import answers `answer`. */
const importAnswers =
  (answer: unknown) =>
  (call: Call): Response =>
    call.url === IMPORT_URL ? json(answer, 201) : notFound()

for (const args of [
  ['publish', URL_INPUT],
  ['publish', URL_INPUT, '--public'],
  ['source', URL_INPUT]
]) {
  const name = args.join(' ').replace(URL_INPUT, '<url>')

  Deno.test(`${name} - an import that answers for another API fails and says nothing was created`, async () => {
    const { run } = await runCli(
      [...args, '--token', 'pat-123'],
      importAnswers(importedAs('petstore', { isNewApi: false, deduped: true }))
    )

    assertEquals(run.exitCode, 1)
    assertStringIncludes(
      run.stderr,
      `Publish failed (conflict): ${URL_INPUT} already belongs to @acme/petstore: @acme/pets was not created.\n`
    )
    assertEquals(run.stderr.includes('new revision'), false)
    assertEquals(run.stdout, '')
  })
}

Deno.test('publish <url> --json - a new revision of another API is reported with the conflict', async () => {
  const { run } = await runCli(
    ['publish', URL_INPUT, '--json', '--token', 'pat-123'],
    importAnswers(importedAs('petstore', { isNewApi: false, deduped: false }))
  )

  assertEquals(run.exitCode, 1)
  assertEquals(JSON.parse(run.stdout), {
    type: 'failed',
    code: 'conflict',
    message: `${URL_INPUT} already belongs to @acme/petstore: @acme/pets was not created. The hub added a new revision to @acme/petstore.`,
    origin: HUB,
    env: 'production'
  })
})

Deno.test('publish <url> - an import answer that differs only in case is the same API', async () => {
  const { run } = await runCli(
    ['publish', URL_INPUT, '--token', 'pat-123'],
    importAnswers(importedAs('Pets', { isNewApi: false, deduped: true }))
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'Published @acme/Pets revision 1a2b3c4d5e6f')
})

Deno.test('publish <url> - a new API under the hub spelling of the slug is a success', async () => {
  // The hub slugifies the requested slug: `@acme/Pet_Store` is made as `pet-store`.
  const { run } = await runCli(
    ['publish', URL_INPUT, '--token', 'pat-123'],
    importAnswers(importedAs('pet-store', { isNewApi: true, deduped: false }))
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'created API @acme/pet-store (private)')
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

Deno.test('publish <url> --no-refetch - downloads the URL and uploads it with originUrl and originRefetch=false, never the sources route', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--no-refetch', '--token', 'pat-123'],
    withUpload(call =>
      call.url === URL_INPUT ? new Response(DOCUMENT) : json(imported({ isNewApi: false }))
    )
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'Published @acme/pets revision 1a2b3c4d5e6f')
  assertEquals(
    calls.map(({ method, url, authorization }) => ({ method, url, authorization })),
    [
      { method: 'GET', url: URL_INPUT, authorization: undefined },
      { method: 'POST', url: UPLOADS_URL, authorization: 'Bearer pat-123' },
      { method: 'POST', url: UPLOAD_URL, authorization: undefined },
      { method: 'POST', url: FROM_UPLOAD_URL, authorization: 'Bearer pat-123' }
    ]
  )
  assertEquals(calls[2].body, DOCUMENT)
  assertEquals(toPublishBodies(calls), [
    {
      uploadId: 'upload-1',
      owner: 'acme',
      slug: 'pets',
      mode: 'revision',
      originUrl: URL_INPUT,
      originRefetch: false
    }
  ])
})

Deno.test('publish <url> --no-refetch - creates a missing API private from the download as for a file', async () => {
  const { run, calls } = await runCli(
    ['publish', URL_INPUT, '--no-refetch', '--token', 'pat-123'],
    missingApiRoute
  )

  assertEquals(run.exitCode, 0)
  assertStringIncludes(run.stdout, 'created API @acme/pets (private)')
  // One download and one file: the create publishes the same upload again.
  assertEquals(
    calls.map(call => [call.method, call.url]),
    [['GET', URL_INPUT], ...UPLOAD_STEPS, ['POST', FROM_UPLOAD_URL]]
  )
  assertEquals(calls[2].body, DOCUMENT)
  // The create keeps the origin and the refetch setting of the first publish.
  const origin = { originUrl: URL_INPUT, originRefetch: false }
  assertEquals(toPublishBodies(calls), [
    { uploadId: 'upload-1', owner: 'acme', slug: 'pets', mode: 'revision', ...origin },
    {
      uploadId: 'upload-1',
      owner: 'acme',
      slug: 'pets',
      mode: 'publish',
      visibility: 'private',
      ...origin
    }
  ])
})

Deno.test('publish <url> without --no-refetch and publish <file> send no originRefetch', async () => {
  const runs = [
    await runCli(['publish', URL_INPUT, '--token', 'pat-123'], () => json(apiSource)),
    await runCli(
      ['publish', 'openapi.json', '--token', 'pat-123'],
      withUpload(() => json(imported({ isNewApi: false })))
    ),
    await runCli(
      ['publish', 'openapi.json', '--origin-url', URL_INPUT, '--token', 'pat-123'],
      withUpload(() => json(imported({ isNewApi: false })))
    ),
    await runCli(
      ['publish', 'openapi.json', '--public', '--token', 'pat-123'],
      withUpload(call => (call.method === 'GET' ? notFound() : json(imported({ isNewApi: true }))))
    )
  ]

  for (const { run, calls } of runs) {
    assertEquals(run.exitCode, 0, run.stderr)
    assertEquals(calls.length > 0, true)
    for (const call of calls) {
      assertEquals(new URL(call.url).searchParams.has('originRefetch'), false, call.url)
      assertEquals(call.body?.includes('originRefetch') ?? false, false, call.body)
    }
  }
  // Each file run published its upload, so the loop above read a publish body.
  assertEquals(
    runs.map(({ calls }) => toPublishBodies(calls).length),
    [0, 1, 1, 1]
  )
  // The file with --origin-url still sends its origin.
  assertEquals(toPublishBodies(runs[2].calls), [
    { uploadId: 'upload-1', owner: 'acme', slug: 'pets', mode: 'revision', originUrl: URL_INPUT }
  ])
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
