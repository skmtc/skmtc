import { assertEquals } from '@std/assert'
import { publishSchemaUpload, storeSchemaUpload } from '@/lib/schema-upload.ts'

const originalFetch = globalThis.fetch

type Call = {
  url: string
  method?: string
  authorization?: string
  contentType?: string
  body?: string
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const DOCUMENT = 'openapi: 3.1.0\n'

const UPLOADS_URL = 'https://hub.test/v1/apis/publish/uploads?filename=openapi.yaml'
const UPLOAD_URL = 'https://hub.test/v1/apis/publish/uploads/token-1'

const created = (): Response =>
  json({ uploadId: 'upload-1', uploadUrl: UPLOAD_URL, expiresAt: '2027-01-01T00:00:00Z' }, 201)

const stored = (): Response => json({ uploadId: 'upload-1', message: 'stored' }, 201)

const toBodyText = (body: RequestInit['body']): string | undefined => {
  if (typeof body === 'string') return body
  return body instanceof Uint8Array ? new TextDecoder().decode(body) : undefined
}

/** Run `run` with `fetch` answered by `fetchStub`; returns the calls it got. */
const withFetch = async (
  fetchStub: (call: Call) => Response,
  run: () => Promise<void>
): Promise<Call[]> => {
  const calls: Call[] = []
  globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    const call = {
      url: input.toString(),
      method: init?.method,
      authorization: headers.get('authorization') ?? undefined,
      contentType: headers.get('content-type') ?? undefined,
      body: toBodyText(init?.body)
    }
    calls.push(call)
    return Promise.resolve(fetchStub(call))
  }
  try {
    await run()
  } finally {
    globalThis.fetch = originalFetch
  }
  return calls
}

const STORE = {
  origin: 'https://hub.test',
  token: 'pat-123',
  bytes: new TextEncoder().encode(DOCUMENT),
  filename: 'openapi.yaml'
}

Deno.test('storeSchemaUpload - sends the token on the upload request and none with the file', async () => {
  const calls = await withFetch(
    call => (call.url === UPLOAD_URL ? stored() : created()),
    async () => {
      const result = await storeSchemaUpload(STORE)

      assertEquals(result, { type: 'stored', uploadId: 'upload-1' })
    }
  )

  // The upload URL is the credential of the file. A token sent to it would
  // reach whatever host the answer of step 1 named.
  assertEquals(calls, [
    {
      url: UPLOADS_URL,
      method: 'POST',
      authorization: 'Bearer pat-123',
      contentType: undefined,
      body: undefined
    },
    {
      url: UPLOAD_URL,
      method: 'POST',
      authorization: undefined,
      contentType: 'application/octet-stream',
      body: DOCUMENT
    }
  ])
})

Deno.test('storeSchemaUpload - encodes the file name in the query of the upload request', async () => {
  const calls = await withFetch(
    call => (call.url === UPLOAD_URL ? stored() : created()),
    async () => {
      await storeSchemaUpload({ ...STORE, filename: 'pets & owners.yaml' })
    }
  )

  // Unencoded, the `&` would start a second query member and cut the name.
  assertEquals(new URL(calls[0].url).searchParams.get('filename'), 'pets & owners.yaml')
})

Deno.test('storeSchemaUpload - a refused upload request is refused with the hub response, and no file is sent', async () => {
  const calls = await withFetch(
    () => json({ code: 'forbidden', message: 'The token has no publish:schemas scope.' }, 403),
    async () => {
      const result = await storeSchemaUpload(STORE)

      if (result.type !== 'refused') throw new Error('expected a refused result')
      assertEquals(result.response.status, 403)
      const body: unknown = await result.response.json()
      assertEquals(body, {
        code: 'forbidden',
        message: 'The token has no publish:schemas scope.'
      })
    }
  )

  assertEquals(
    calls.map(call => call.url),
    [UPLOADS_URL]
  )
})

Deno.test('storeSchemaUpload - a refused file is refused with the hub response', async () => {
  const calls = await withFetch(
    call =>
      call.url === UPLOAD_URL
        ? json({ code: 'payload_too_large', message: 'The document is too large.' }, 413)
        : created(),
    async () => {
      const result = await storeSchemaUpload(STORE)

      // `stored` here would publish an upload that holds no file.
      if (result.type !== 'refused') throw new Error('expected a refused result')
      assertEquals(result.response.status, 413)
      const body: unknown = await result.response.json()
      assertEquals(body, { code: 'payload_too_large', message: 'The document is too large.' })
    }
  )

  assertEquals(
    calls.map(call => call.url),
    [UPLOADS_URL, UPLOAD_URL]
  )
})

Deno.test('storeSchemaUpload - an upload answer with no ID or URL is refused as a 502, and no file is sent', async () => {
  const answers = [
    () => json({ uploadUrl: UPLOAD_URL }, 201),
    () => json({ uploadId: 'upload-1' }, 201),
    () => json({ uploadId: 1, uploadUrl: UPLOAD_URL }, 201),
    () => new Response('not json', { status: 201 })
  ]

  for (const answer of answers) {
    const calls = await withFetch(answer, async () => {
      const result = await storeSchemaUpload(STORE)

      if (result.type !== 'refused') throw new Error('expected a refused result')
      assertEquals(result.response.status, 502)
      const body: unknown = await result.response.json()
      assertEquals(body, {
        message: 'the hub made an upload, but its answer had no ID or URL'
      })
    })

    // Without a URL from the hub there is nowhere to send the file.
    assertEquals(
      calls.map(call => call.url),
      [UPLOADS_URL]
    )
  }
})

Deno.test('storeSchemaUpload - a timeout while it reads the upload answer is thrown, not read as an answer with no ID', async () => {
  const stalled = (): Response =>
    new Response(
      new ReadableStream({
        pull: controller => controller.error(new DOMException('timed out', 'TimeoutError'))
      }),
      { status: 201 }
    )

  await withFetch(stalled, async () => {
    const outcome = await storeSchemaUpload(STORE).then(
      () => 'answered',
      (error: unknown) => (error instanceof DOMException ? error.name : 'other error')
    )

    // The trap: the caller reports a thrown timeout as `network`. Read as
    // "no body", it becomes a 502 of the hub, which the hub never sent.
    assertEquals(outcome, 'TimeoutError')
  })
})

Deno.test('publishSchemaUpload - posts the body as JSON to from-upload, with the token', async () => {
  const calls = await withFetch(
    () => json({ deduped: false }, 201),
    async () => {
      const response = await publishSchemaUpload({
        origin: 'https://hub.test',
        token: 'pat-123',
        body: { uploadId: 'upload-1', owner: 'acme', slug: 'pets', mode: 'revision' }
      })

      assertEquals(response.status, 201)
    }
  )

  assertEquals(calls, [
    {
      url: 'https://hub.test/v1/apis/publish/from-upload',
      method: 'POST',
      authorization: 'Bearer pat-123',
      contentType: 'application/json',
      body: JSON.stringify({
        uploadId: 'upload-1',
        owner: 'acme',
        slug: 'pets',
        mode: 'revision'
      })
    }
  ])
})
