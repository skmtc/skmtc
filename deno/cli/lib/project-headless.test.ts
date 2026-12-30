import { assertEquals, assertStringIncludes } from '@std/assert'
import { join } from '@std/path/join'
import { type CreateResult, createHeadless } from '@/lib/project-headless.ts'
import { printCreateResult } from '@/commands/project.ts'
import { Manager } from '@/lib/manager.ts'
import { SkmtcRoot } from '@/lib/skmtc-root.ts'

const originalFetch = globalThis.fetch
const originalCwd = Deno.cwd()

type Call = { url: string; method?: string; body?: string }

/**
 * A workspace root outside any `.skmtc` ancestor, so `toAbsoluteRootPath`
 * resolves to the cwd: the test runs with the root as its cwd.
 */
const makeFixture = async ({
  api,
  source,
  settings = { basePath: '.' }
}: {
  api?: string
  source?: string
  settings?: Record<string, unknown>
}): Promise<string> => {
  const root = await Deno.makeTempDir()
  const projectPath = join(root, '.skmtc', 'pets')
  await Deno.mkdir(join(projectPath, '.settings'), { recursive: true })
  await Deno.writeTextFile(join(projectPath, 'deno.json'), JSON.stringify({ name: '@acme/stack' }))
  await Deno.writeTextFile(
    join(projectPath, '.settings', 'skmtc.config.json'),
    JSON.stringify({ api, source, settings })
  )
  // Only a file source has a file to write.
  if (source && !/^https?:\/\//i.test(source)) {
    await Deno.mkdir(join(root, 'schemas'), { recursive: true })
    await Deno.writeTextFile(join(root, source), 'openapi: 3.1.0\n')
  }

  return root
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Answers every hub call `project create` makes after the API stage. */
const hubResponse = (url: string): Response =>
  url.endsWith('/v1/projects')
    ? json({ htmlUrl: 'https://skmtc.test/acme/projects/pets-app' }, 201)
    : json({ enrichments: [] })

const UPLOAD_URL = 'https://hub.test/v1/apis/publish/uploads/token-1'
const FROM_UPLOAD_URL = 'https://hub.test/v1/apis/publish/from-upload'

/** The answer of step 1 or step 2 of a schema upload. Nothing for any other call. */
const uploadResponse = (url: string): Response | undefined => {
  if (url === UPLOAD_URL) return json({ uploadId: 'upload-1', message: 'stored' }, 201)
  if (url.startsWith('https://hub.test/v1/apis/publish/uploads?')) {
    return json(
      { uploadId: 'upload-1', uploadUrl: UPLOAD_URL, expiresAt: '2027-01-01T00:00:00Z' },
      201
    )
  }
  return undefined
}

/**
 * A hub that stores the upload and answers the publish of it with
 * `published`. Any other call gets `hubResponse`.
 */
const toUploadHub =
  (published: () => Response) =>
  (call: Call): Response => {
    const upload = uploadResponse(call.url)
    if (upload) return upload
    return call.url === FROM_UPLOAD_URL ? published() : hubResponse(call.url)
  }

/** The JSON body of the first publish of an upload. */
const fromUploadBody = (calls: Call[]): unknown => {
  const publish = calls.find(call => call.url === FROM_UPLOAD_URL)
  if (publish?.body === undefined) throw new Error('expected a from-upload call with a body')
  return JSON.parse(publish.body)
}

const withFixture = async (
  root: string,
  fetchStub: (call: Call) => Response | Promise<Response>,
  run: (skmtcRoot: SkmtcRoot) => Promise<void>
): Promise<void> => {
  Deno.chdir(root)
  try {
    // Stubbed before the open: opening a project reads a URL source.
    globalThis.fetch = (input: string | URL | Request, init?: RequestInit) =>
      Promise.resolve(
        fetchStub(
          typeof init?.body === 'string'
            ? { url: input.toString(), method: init?.method, body: init.body }
            : { url: input.toString(), method: init?.method }
        )
      )
    const skmtcRoot = await SkmtcRoot.open(new Manager())
    await run(skmtcRoot)
  } finally {
    globalThis.fetch = originalFetch
    Deno.chdir(originalCwd)
    await Deno.remove(root, { recursive: true })
  }
}

Deno.test('createHeadless - adds the local file schema as a revision of client.json#api', async () => {
  const root = await makeFixture({ api: '@acme/pets', source: 'schemas/openapi.yaml' })
  const calls: Call[] = []
  const hub = toUploadHub(() => json({ deduped: true }, 201))

  await withFixture(
    root,
    call => {
      calls.push(call)
      return hub(call)
    },
    async skmtcRoot => {
      const result = await createHeadless({
        skmtcRoot,
        projectName: 'pets',
        name: 'pets-app',
        token: 'pat-123',
        origin: 'https://hub.test'
      })

      assertEquals(result.type, 'created')
      assertEquals(calls[0], {
        url: 'https://hub.test/v1/apis/publish/uploads?filename=openapi.yaml',
        method: 'POST'
      })
      assertEquals(
        calls.map(call => call.url),
        [
          'https://hub.test/v1/apis/publish/uploads?filename=openapi.yaml',
          UPLOAD_URL,
          FROM_UPLOAD_URL,
          'https://hub.test/v1/projects',
          'https://hub.test/v1/projects/acme/pets-app/client-config'
        ]
      )
      // No visibility: revision mode adds to the API and never creates one.
      assertEquals(fromUploadBody(calls), {
        uploadId: 'upload-1',
        owner: 'acme',
        slug: 'pets',
        mode: 'revision'
      })
    }
  )
})

Deno.test('createHeadless - a network error during the revision upload is a failed api stage', async () => {
  const root = await makeFixture({ api: '@acme/pets', source: 'schemas/openapi.yaml' })
  const calls: Call[] = []

  await withFixture(
    root,
    call => {
      calls.push(call)
      throw new TypeError('error sending request: dns error')
    },
    async skmtcRoot => {
      const result = await createHeadless({
        skmtcRoot,
        projectName: 'pets',
        name: 'pets-app',
        token: 'pat-123',
        origin: 'https://hub.test'
      })

      if (result.type !== 'failed') throw new Error('expected a failed result')
      assertEquals(result.stage, 'api')
      assertStringIncludes(result.reason, 'schema revision upload failed: error sending request')
      // The failure stops before the project is created.
      assertEquals(calls.length, 1)
    }
  )
})

Deno.test('createHeadless - sends an API account and slug with URL characters whole, as JSON fields', async () => {
  // `parseScopedName` accepts `?` and `#`. In a URL they would cut the path
  // or add a query. The publish of an upload names the API in its body.
  const root = await makeFixture({ api: '@acme/pets?x=1', source: 'schemas/openapi.yaml' })
  const calls: Call[] = []
  const hub = toUploadHub(() => json({ deduped: false }, 201))

  await withFixture(
    root,
    call => {
      calls.push(call)
      return hub(call)
    },
    async skmtcRoot => {
      await createHeadless({
        skmtcRoot,
        projectName: 'pets',
        name: 'pets-app',
        token: 'pat-123',
        origin: 'https://hub.test'
      })

      assertEquals(
        calls.slice(0, 3).map(call => call.url),
        ['https://hub.test/v1/apis/publish/uploads?filename=openapi.yaml', UPLOAD_URL, FROM_UPLOAD_URL]
      )
      assertEquals(fromUploadBody(calls), {
        uploadId: 'upload-1',
        owner: 'acme',
        slug: 'pets?x=1',
        mode: 'revision'
      })
    }
  )
})

Deno.test('createHeadless - takes the filename after a Windows-style separator', async () => {
  const root = await makeFixture({ api: '@acme/pets', source: 'schemas\\openapi.json' })
  const calls: Call[] = []
  const hub = toUploadHub(() => json({ deduped: false }, 201))

  await withFixture(
    root,
    call => {
      calls.push(call)
      return hub(call)
    },
    async skmtcRoot => {
      await createHeadless({
        skmtcRoot,
        projectName: 'pets',
        name: 'pets-app',
        token: 'pat-123',
        origin: 'https://hub.test'
      })

      // The file name is in the query of step 1: the hub reads its extension.
      assertEquals(calls[0]?.url, 'https://hub.test/v1/apis/publish/uploads?filename=openapi.json')
    }
  )
})

Deno.test('createHeadless - a network error while registering the schema is a failed api stage', async () => {
  const root = await makeFixture({ source: 'schemas/openapi.yaml' })
  const calls: Call[] = []

  await withFixture(
    root,
    call => {
      calls.push(call)
      throw new TypeError('error sending request: dns error')
    },
    async skmtcRoot => {
      const result = await createHeadless({
        skmtcRoot,
        projectName: 'pets',
        name: 'pets-app',
        token: 'pat-123',
        origin: 'https://hub.test'
      })

      if (result.type !== 'failed') throw new Error('expected a failed result')
      assertEquals(result.stage, 'api')
      assertStringIncludes(result.reason, 'schema register failed: error sending request')
      assertEquals(
        calls.map(call => call.url),
        ['https://hub.test/v1/apis/publish/uploads?filename=openapi.yaml']
      )
    }
  )
})

// --- schemaStep ---------------------------------------------------------------

/** Run `createHeadless` against the fixture; returns the result and the calls. */
const runCreate = async (
  fixture: { api?: string; source?: string; settings?: Record<string, unknown> },
  fetchStub: (call: Call) => Response
): Promise<{ result: CreateResult; calls: Call[] }> => {
  const root = await makeFixture(fixture)
  const calls: Call[] = []
  let result: CreateResult | undefined
  await withFixture(
    root,
    call => {
      calls.push(call)
      return fetchStub(call)
    },
    async skmtcRoot => {
      result = await createHeadless({
        skmtcRoot,
        projectName: 'pets',
        name: 'pets-app',
        token: 'pat-123',
        origin: 'https://hub.test'
      })
    }
  )
  if (!result) throw new Error('createHeadless did not run')
  return { result, calls }
}

/** The settings of the seed PUT to client-config. */
const seededSettings = (calls: Call[]): Record<string, unknown> => {
  const seed = calls.find(call => call.method === 'PUT' && call.url.endsWith('/client-config'))
  return JSON.parse(seed?.body ?? '{}').settings
}

Deno.test('createHeadless - the seed sends settings.parse as parse', async () => {
  const { calls } = await runCreate(
    { api: '@acme/pets', settings: { basePath: '.', parse: { not: 'unknown' } } },
    call => hubResponse(call.url)
  )
  const sent = seededSettings(calls)

  assertEquals(sent.parse, { not: 'unknown' })
  assertEquals('system' in sent, false)
})

Deno.test('createHeadless - the seed sends settings.system as parse, never as system', async () => {
  const { calls } = await runCreate(
    { api: '@acme/pets', settings: { basePath: '.', system: { not: 'unknown' } } },
    call => hubResponse(call.url)
  )
  const sent = seededSettings(calls)

  assertEquals(sent.parse, { not: 'unknown' })
  assertEquals('system' in sent, false)
})

const schemaStepOf = (result: CreateResult): string => {
  if (result.type !== 'created') throw new Error(`expected a created result: ${result.reason}`)
  return result.schemaStep
}

Deno.test('createHeadless - schemaStep is revision-added when the hub adds a revision', async () => {
  const { result } = await runCreate(
    { api: '@acme/pets', source: 'schemas/openapi.yaml' },
    toUploadHub(() => json({ deduped: false }, 201))
  )

  assertEquals(schemaStepOf(result), 'revision-added')
})

Deno.test('createHeadless - schemaStep is revision-added when the 201 body does not parse', async () => {
  const { result } = await runCreate(
    { api: '@acme/pets', source: 'schemas/openapi.yaml' },
    toUploadHub(() => new Response('not json', { status: 201 }))
  )

  assertEquals(schemaStepOf(result), 'revision-added')
})

Deno.test('createHeadless - schemaStep is unchanged when the hub deduped the file', async () => {
  const { result } = await runCreate(
    { api: '@acme/pets', source: 'schemas/openapi.yaml' },
    toUploadHub(() => json({ deduped: true }, 201))
  )

  assertEquals(schemaStepOf(result), 'unchanged')
})

Deno.test('createHeadless - schemaStep is url-not-uploaded for a URL source', async () => {
  const { result, calls } = await runCreate(
    { api: '@acme/pets', source: 'https://example.test/openapi.yaml' },
    call =>
      call.url.startsWith('https://example.test/')
        ? new Response('openapi: 3.1.0\n', { status: 200 })
        : hubResponse(call.url)
  )

  assertEquals(schemaStepOf(result), 'url-not-uploaded')
  assertEquals(
    calls.map(call => call.url),
    [
      'https://example.test/openapi.yaml',
      'https://hub.test/v1/projects',
      'https://hub.test/v1/projects/acme/pets-app/client-config'
    ]
  )
})

Deno.test('createHeadless - schemaStep is no-source when client.json#source is empty', async () => {
  const { result, calls } = await runCreate({ api: '@acme/pets' }, call => hubResponse(call.url))

  assertEquals(schemaStepOf(result), 'no-source')
  assertEquals(
    calls.filter(call => call.url.includes('/revisions') || call.url.includes('/v1/apis/')),
    []
  )
})

Deno.test('createHeadless - schemaStep is registered when client.json#api is not set', async () => {
  const { result } = await runCreate(
    { source: 'schemas/openapi.yaml' },
    toUploadHub(() => json({ api: { owner: { handle: 'acme' }, slug: 'pets' } }, 201))
  )

  assertEquals(schemaStepOf(result), 'registered')
})

Deno.test('createHeadless - registering a file publishes the upload as a new public API, with no slug', async () => {
  const { calls } = await runCreate(
    { source: 'schemas/openapi.yaml' },
    toUploadHub(() => json({ api: { owner: { handle: 'acme' }, slug: 'pets' } }, 201))
  )

  assertEquals(
    calls.slice(0, 3).map(call => call.url),
    ['https://hub.test/v1/apis/publish/uploads?filename=openapi.yaml', UPLOAD_URL, FROM_UPLOAD_URL]
  )
  // A slug here would name the API before the hub read the title of the
  // document. Revision mode would create nothing.
  assertEquals(fromUploadBody(calls), {
    uploadId: 'upload-1',
    owner: 'acme',
    visibility: 'public',
    mode: 'publish'
  })
})

Deno.test('createHeadless - bytes that a private API of the owner already has give that API: the same upload is published as private', async () => {
  const publishes: unknown[] = []

  // The hub answers with the API that has these bytes only when the
  // visibility matches. `skmtc api publish` makes an API private.
  const { result, calls } = await runCreate({ source: 'schemas/openapi.yaml' }, call => {
    const upload = uploadResponse(call.url)
    if (upload) return upload
    if (call.url !== FROM_UPLOAD_URL) return hubResponse(call.url)

    const body: unknown = JSON.parse(call.body ?? '')
    publishes.push(body)

    return publishes.length === 1
      ? json({ code: 'conflict', message: 'This API is private; choose that visibility.' }, 409)
      : json({ api: { owner: { handle: 'acme' }, slug: 'pets' }, deduped: true }, 201)
  })

  // The trap: the route that took the file itself answered with the API. A
  // 409 here stops `project create` for each user who published first.
  assertEquals(result.type, 'created')
  assertEquals(publishes, [
    { uploadId: 'upload-1', owner: 'acme', visibility: 'public', mode: 'publish' },
    { uploadId: 'upload-1', owner: 'acme', visibility: 'private', mode: 'publish' }
  ])
  // The file went to the hub one time.
  assertEquals(calls.filter(call => call.url === UPLOAD_URL).length, 1)
})

Deno.test('createHeadless - a refused upload request is a failed register with the status, and sends no file', async () => {
  const { result, calls } = await runCreate({ source: 'schemas/openapi.yaml' }, () =>
    json({ code: 'forbidden', message: 'The token has no publish:schemas scope.' }, 403)
  )

  if (result.type !== 'failed') throw new Error('expected a failed result')
  assertEquals(result.stage, 'api')
  assertStringIncludes(result.reason, 'schema register failed (403)')
  assertStringIncludes(result.reason, 'The token has no publish:schemas scope.')
  assertEquals(
    calls.map(call => call.url),
    ['https://hub.test/v1/apis/publish/uploads?filename=openapi.yaml']
  )
})

// --- printCreateResult -------------------------------------------------------

const capture = (run: () => void): { out: string[]; err: string[] } => {
  const out: string[] = []
  const err: string[] = []
  const originalLog = console.log
  const originalError = console.error
  console.log = (...args: unknown[]) => out.push(args.join(' '))
  console.error = (...args: unknown[]) => err.push(args.join(' '))
  try {
    run()
  } finally {
    console.log = originalLog
    console.error = originalError
  }
  return { out, err }
}

const CREATED: CreateResult = {
  type: 'created',
  projectName: 'pets',
  project: { account: 'acme', slug: 'pets-app' },
  origin: 'https://hub.test',
  stack: 'acme/stack',
  api: { account: 'acme', slug: 'pets' },
  apiRegistered: false,
  schemaStep: 'revision-added',
  enrichmentCount: 0,
  remoteWritten: false
}

const schemaLineOf = (result: CreateResult): string | undefined =>
  capture(() => printCreateResult(result, { format: 'text' })).out.find(line =>
    line.startsWith('  schema: ')
  )

Deno.test('printCreateResult - text names a registered schema', () => {
  assertEquals(
    schemaLineOf({ ...CREATED, apiRegistered: true, schemaStep: 'registered' }),
    '  schema: registered from skmtc.config.json#source'
  )
})

Deno.test('printCreateResult - text names an added revision', () => {
  assertEquals(
    schemaLineOf({ ...CREATED, schemaStep: 'revision-added' }),
    '  schema: added a new revision from the local file'
  )
})

Deno.test('printCreateResult - text names an unchanged file', () => {
  assertEquals(
    schemaLineOf({ ...CREATED, schemaStep: 'unchanged' }),
    '  schema: unchanged (the hub already had this file)'
  )
})

Deno.test('printCreateResult - text says a URL source was not uploaded and may be older', () => {
  assertEquals(
    schemaLineOf({ ...CREATED, schemaStep: 'url-not-uploaded' }),
    "  schema: not uploaded (URL source); bound the hub's latest revision of acme/pets, which may be older than the document at the URL now"
  )
})

Deno.test('printCreateResult - text says there was no source', () => {
  assertEquals(
    schemaLineOf({ ...CREATED, schemaStep: 'no-source' }),
    "  schema: no skmtc.config.json#source; bound the hub's latest revision of acme/pets"
  )
})

Deno.test('printCreateResult - the schema line follows the api line', () => {
  const { out } = capture(() => printCreateResult(CREATED, { format: 'text' }))

  const apiLine = out.indexOf('  api: acme/pets')
  assertEquals(out.slice(apiLine, apiLine + 2), [
    '  api: acme/pets',
    '  schema: added a new revision from the local file'
  ])
})

Deno.test('printCreateResult - JSON output carries schemaStep', () => {
  const { out } = capture(() =>
    printCreateResult({ ...CREATED, schemaStep: 'url-not-uploaded' }, { format: 'json' })
  )

  assertEquals(JSON.parse(out.join('\n')).schemaStep, 'url-not-uploaded')
})
