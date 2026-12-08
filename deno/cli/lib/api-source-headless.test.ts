import { assertEquals, assertStringIncludes } from '@std/assert'
import { apiSourceHeadless, apiSourceSetHeadless } from '@/lib/api-source-headless.ts'
import {
  printApiPublishResult,
  renderApiPublish,
  renderApiSource,
  runApiPublish,
  runApiSource
} from '@/commands/api.ts'
import { withEnv } from '@/tests/mocks/env.mock.ts'
import { withCapturedExit } from '@/tests/mocks/exit.mock.ts'
import { parseApiCli } from '@/tests/mocks/api-cli.mock.ts'
import {
  withNeverAnsweringFetch,
  withStallingBodyFetch
} from '@/tests/mocks/never-answering-fetch.mock.ts'

const originalFetch = globalThis.fetch

type Call = { url: string; method?: string; authorization?: string; body?: unknown }

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const URL_INPUT = 'https://petstore.example.com/openapi.json'

/** The hub's `ApiSource`, as the sources route answers it. */
const apiSource = (fields: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'src_1',
  type: 'direct_url',
  url: URL_INPUT,
  requestMethod: 'GET',
  isPrimary: true,
  refetchEnabled: true,
  lastCheckedAt: '2026-12-07T10:00:00.000Z',
  lastStatus: 'updated',
  createdAt: '2026-12-07T10:00:00.000Z',
  ...fields
})

/** An upload source: primary, never refetched, no URL. */
const uploadSource = {
  id: 'src_0',
  type: 'upload',
  requestMethod: 'GET',
  isPrimary: true,
  refetchEnabled: false,
  lastCheckedAt: '2026-07-26T13:14:56.000Z',
  lastStatus: 'updated',
  createdAt: '2026-07-26T13:14:56.000Z'
}

const BASE = {
  api: { account: 'acme', slug: 'pets' },
  origin: 'https://api.skmtc.dev',
  env: 'production' as const
}

const withFetch = async (
  fetchStub: (call: Call) => Response | Promise<Response>,
  run: () => Promise<void>
): Promise<void> => {
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) =>
    fetchStub({
      url: input.toString(),
      method: init?.method,
      authorization: new Headers(init?.headers).get('authorization') ?? undefined,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    })
  try {
    await run()
  } finally {
    globalThis.fetch = originalFetch
  }
}

/** No ambient token and an empty home folder, so no stored login. */
const withTerminal = async (run: () => Promise<void>): Promise<void> => {
  const home = await Deno.makeTempDir()
  try {
    await withEnv(
      {
        HOME: home,
        USERPROFILE: home,
        SKMTC_HUB_TOKEN: undefined,
        SKMTC_ENV: undefined,
        SKMTC_API_ORIGIN: undefined
      },
      run
    )
  } finally {
    await Deno.remove(home, { recursive: true })
  }
}

// --- set: the request -----------------------------------------------------------

Deno.test('apiSourceSetHeadless - posts url and refetchEnabled with the bearer token, and reads the source', async () => {
  const calls: Call[] = []
  await withFetch(
    call => {
      calls.push(call)
      return json(apiSource({ url: 'https://petstore.example.com/openapi.json?normalized' }))
    },
    async () => {
      const result = await apiSourceSetHeadless({ ...BASE, url: URL_INPUT, token: 'pat-123' })

      assertEquals(calls, [
        {
          url: 'https://api.skmtc.dev/v1/apis/acme/pets/sources',
          method: 'POST',
          authorization: 'Bearer pat-123',
          body: { url: URL_INPUT, refetchEnabled: true }
        }
      ])
      // The hub normalizes the URL: the result is the stored one.
      assertEquals(result, {
        type: 'set',
        source: {
          url: 'https://petstore.example.com/openapi.json?normalized',
          lastCheckedAt: '2026-12-07T10:00:00.000Z',
          lastStatus: 'updated',
          lastError: null
        }
      })
    }
  )
})

Deno.test('apiSourceSetHeadless - a 200 the CLI cannot read is hub-error naming the field', async () => {
  await withFetch(
    () => json(apiSource({ lastStatus: 'pending' })),
    async () => {
      const result = await apiSourceSetHeadless({ ...BASE, url: URL_INPUT, token: 'pat-123' })
      assertEquals(result.type === 'failed' ? result.code : result.type, 'hub-error')
      assertStringIncludes(result.type === 'failed' ? result.message : '', 'lastStatus')
    }
  )
})

for (const [label, fields] of [
  ['not primary', { isPrimary: false }],
  ['not refetched', { refetchEnabled: false }],
  ['without a url', { url: undefined }]
] as const) {
  Deno.test(`apiSourceSetHeadless - a 200 with a source ${label} is not-live`, async () => {
    await withFetch(
      () => json(apiSource(fields)),
      async () => {
        const result = await apiSourceSetHeadless({ ...BASE, url: URL_INPUT, token: 'pat-123' })
        assertEquals(result.type === 'failed' ? result.code : result.type, 'not-live')
      }
    )
  })
}

Deno.test('apiSourceSetHeadless - 403 gives the scope hint and keeps the authz detail', async () => {
  await withFetch(
    () =>
      json(
        {
          message: 'Forbidden',
          requestId: 'rq-1',
          details: [{ field: 'authz', message: 'scope:write:catalog' }]
        },
        403
      ),
    async () => {
      assertEquals(await apiSourceSetHeadless({ ...BASE, url: URL_INPUT, token: 'pat-123' }), {
        type: 'failed',
        code: 'forbidden',
        status: 403,
        message: 'Forbidden. The token needs the write:catalog scope and writer access to @acme.',
        requestId: 'rq-1',
        details: [{ field: 'authz', message: 'scope:write:catalog' }]
      })
    }
  )
})

const setStatusCases: { status: number; code: string; message: string }[] = [
  {
    status: 401,
    code: 'unauthorized',
    message: 'Invalid token. Sign in again with `skmtc login`, or pass a valid --token.'
  },
  { status: 404, code: 'not-found', message: 'API @acme/pets not found, or you cannot see it.' },
  { status: 422, code: 'unprocessable', message: 'Invalid token' },
  { status: 400, code: 'bad-request', message: 'Invalid token' },
  { status: 503, code: 'hub-error', message: 'Invalid token' }
]

for (const { status, code, message } of setStatusCases) {
  Deno.test(`apiSourceSetHeadless - ${status} is ${code} with its message`, async () => {
    await withFetch(
      () => json({ message: 'Invalid token' }, status),
      async () => {
        const result = await apiSourceSetHeadless({ ...BASE, url: URL_INPUT, token: 'pat-123' })
        assertEquals(result.type === 'failed' ? [result.code, result.status] : [], [code, status])
        assertEquals(result.type === 'failed' ? result.message : undefined, message)
      }
    )
  })
}

Deno.test('apiSourceSetHeadless - a hub that never answers is network, within the timeout', async () => {
  await withNeverAnsweringFetch(async () => {
    const result = await apiSourceSetHeadless({
      ...BASE,
      url: URL_INPUT,
      token: 'pat-123',
      timeoutMs: 10
    })
    assertEquals(result.type === 'failed' ? result.code : result.type, 'network')
  })
})

Deno.test('apiSourceSetHeadless - a 200 whose body stalls is network, not a malformed answer', async () => {
  await withStallingBodyFetch(200, async () => {
    const result = await apiSourceSetHeadless({
      ...BASE,
      url: URL_INPUT,
      token: 'pat-123',
      timeoutMs: 10
    })
    assertEquals(result.type === 'failed' ? result.code : result.type, 'network')
  })
})

// --- read: the request ----------------------------------------------------------

Deno.test('apiSourceHeadless - reads the API with the token and picks the live source', async () => {
  const calls: Call[] = []
  await withFetch(
    call => {
      calls.push(call)
      return json({
        sources: [
          uploadSource,
          apiSource({ id: 'src_2', url: 'https://old.example.com/a.json', isPrimary: false }),
          apiSource({ lastStatus: 'error', lastError: 'fetch failed: 500' })
        ]
      })
    },
    async () => {
      const result = await apiSourceHeadless({ ...BASE, token: 'pat-123' })
      assertEquals(calls, [
        {
          url: 'https://api.skmtc.dev/v1/apis/acme/pets',
          method: undefined,
          authorization: 'Bearer pat-123',
          body: undefined
        }
      ])
      assertEquals(result, {
        type: 'source',
        source: {
          url: URL_INPUT,
          lastCheckedAt: '2026-12-07T10:00:00.000Z',
          lastStatus: 'error',
          lastError: 'fetch failed: 500'
        },
        visibility: null
      })
    }
  )
})

Deno.test('apiSourceHeadless - without a token the request has no authorization', async () => {
  const calls: Call[] = []
  await withFetch(
    call => {
      calls.push(call)
      return json({ sources: [] })
    },
    async () => {
      assertEquals(await apiSourceHeadless({ ...BASE, token: undefined }), {
        type: 'source',
        source: null,
        visibility: null
      })
      assertEquals(calls[0].authorization, undefined)
    }
  )
})

const notLiveCases: { label: string; source: Record<string, unknown> }[] = [
  { label: 'an upload', source: uploadSource },
  { label: 'a URL that is not primary', source: apiSource({ isPrimary: false }) },
  { label: 'a URL that is not refetched', source: apiSource({ refetchEnabled: false }) }
]

for (const { label, source } of notLiveCases) {
  Deno.test(`apiSourceHeadless - ${label} is no live source`, async () => {
    await withFetch(
      () => json({ sources: [source] }),
      async () => {
        assertEquals(await apiSourceHeadless({ ...BASE, token: undefined }), {
          type: 'source',
          source: null,
          visibility: null
        })
      }
    )
  })
}

Deno.test('apiSourceHeadless - an answer without sources is hub-error', async () => {
  await withFetch(
    () => json({ id: 'api_1' }),
    async () => {
      const result = await apiSourceHeadless({ ...BASE, token: undefined })
      assertEquals(result.type === 'failed' ? result.code : result.type, 'hub-error')
    }
  )
})

Deno.test('apiSourceHeadless - 403 names the read scope', async () => {
  await withFetch(
    () => json({ message: 'Forbidden' }, 403),
    async () => {
      const result = await apiSourceHeadless({ ...BASE, token: 'pat-123' })
      assertEquals(
        result.type === 'failed' ? result.message : undefined,
        'Forbidden. The token needs the read:catalog scope and reader access to @acme.'
      )
    }
  )
})

Deno.test('apiSourceHeadless - a 401 says sign in again only when a token was sent', async () => {
  await withFetch(
    () => json({ message: 'Unauthorized' }, 401),
    async () => {
      const withToken = await apiSourceHeadless({ ...BASE, token: 'pat-123' })
      const withoutToken = await apiSourceHeadless({ ...BASE, token: undefined })
      assertEquals(
        withToken.type === 'failed' ? withToken.message : undefined,
        'Unauthorized. Sign in again with `skmtc login`, or pass a valid --token.'
      )
      assertEquals(
        withoutToken.type === 'failed' ? withoutToken.message : undefined,
        'Unauthorized. Sign in with `skmtc login`, set $SKMTC_HUB_TOKEN, or pass --token.'
      )
    }
  )
})

Deno.test('apiSourceHeadless - a hub that never answers is network, within the timeout', async () => {
  await withNeverAnsweringFetch(async () => {
    const result = await apiSourceHeadless({ ...BASE, token: undefined, timeoutMs: 10 })
    assertEquals(result.type === 'failed' ? result.code : result.type, 'network')
  })
})

Deno.test('apiSourceHeadless - a 200 whose body stalls is network', async () => {
  await withStallingBodyFetch(200, async () => {
    const result = await apiSourceHeadless({ ...BASE, token: undefined, timeoutMs: 10 })
    assertEquals(result.type === 'failed' ? result.code : result.type, 'network')
  })
})

// --- the commands ---------------------------------------------------------------

Deno.test('runApiPublish <url> - no token is missing, names skmtc login and sends no request', async () => {
  const calls: Call[] = []
  await withTerminal(() =>
    withFetch(
      call => {
        calls.push(call)
        return json(apiSource())
      },
      async () => {
        const result = await runApiPublish({
          input: URL_INPUT,
          api: BASE.api,
          visibility: 'public',
          originUrl: undefined,
          tokenFlag: undefined,
          envFlag: undefined
        })
        assertEquals(result.type, 'missing')
        if (result.type === 'missing') assertStringIncludes(result.discover, '`skmtc login`')
      }
    )
  )
  assertEquals(calls, [])
})

Deno.test('runApiSource - no token reads the API without one', async () => {
  const calls: Call[] = []
  await withTerminal(() =>
    withFetch(
      call => {
        calls.push(call)
        return json({ sources: [apiSource()] })
      },
      async () => {
        const result = await runApiSource({
          api: BASE.api,
          tokenFlag: undefined,
          envFlag: undefined
        })
        assertEquals(result.type, 'source')
      }
    )
  )
  assertEquals(
    calls.map(call => [call.url, call.authorization]),
    [['https://api.skmtc.dev/v1/apis/acme/pets', undefined]]
  )
})

const SET_RENDER = {
  input: URL_INPUT,
  api: '@acme/pets',
  visibility: undefined,
  originUrl: undefined,
  token: 'pat-123',
  env: undefined
}

Deno.test('renderApiPublish <url> - success exits 0 and prints the live source from the response', async () => {
  await withTerminal(() =>
    withFetch(
      () => json(apiSource()),
      async () => {
        const text = await withCapturedExit(() => renderApiPublish(SET_RENDER))
        assertEquals(text.exitCode, 0)
        assertStringIncludes(text.stdout, `@acme/pets now follows ${URL_INPUT}`)
        assertStringIncludes(text.stdout, 'first fetch: 2026-12-07T10:00:00.000Z (updated)')

        const asJson = await withCapturedExit(() =>
          renderApiPublish({ ...SET_RENDER, jsonFlag: true })
        )
        assertEquals(asJson.exitCode, 0)
        assertEquals(JSON.parse(asJson.stdout), {
          type: 'set',
          api: { account: 'acme', slug: 'pets' },
          source: {
            url: URL_INPUT,
            lastCheckedAt: '2026-12-07T10:00:00.000Z',
            lastStatus: 'updated',
            lastError: null
          },
          origin: 'https://api.skmtc.dev',
          env: 'production'
        })
      }
    )
  )
})

Deno.test('renderApiPublish <url> - a failed first fetch exits 0 and prints lastError', async () => {
  await withTerminal(() =>
    withFetch(
      () => json(apiSource({ lastStatus: 'error', lastError: 'fetch failed: 404 Not Found' })),
      async () => {
        const run = await withCapturedExit(() => renderApiPublish(SET_RENDER))
        assertEquals(run.exitCode, 0)
        assertStringIncludes(run.stdout, '(error)')
        assertStringIncludes(run.stdout, 'error: fetch failed: 404 Not Found')
      }
    )
  )
})

Deno.test('renderApiPublish <url> - a source the hub did not make live exits 1 and does not say now follows', async () => {
  await withTerminal(() =>
    withFetch(
      () => json(apiSource({ isPrimary: false })),
      async () => {
        const run = await withCapturedExit(() => renderApiPublish(SET_RENDER))
        assertEquals(run.exitCode, 1)
        assertEquals(run.stdout.includes('now follows'), false)
        assertStringIncludes(
          run.stderr,
          'Publish failed (not-live, 200): The hub added the source to @acme/pets, but did not make it the live source.'
        )
      }
    )
  )
})

Deno.test('renderApiPublish <url> - a 403 exits 1 and prints the hint and the authz detail', async () => {
  await withTerminal(() =>
    withFetch(
      () =>
        json(
          { message: 'Forbidden', details: [{ field: 'authz', message: 'relation:writer' }] },
          403
        ),
      async () => {
        const run = await withCapturedExit(() => renderApiPublish(SET_RENDER))
        assertEquals(run.exitCode, 1)
        assertStringIncludes(
          run.stderr,
          'Publish failed (forbidden, 403): Forbidden. The token needs the write:catalog scope and writer access to @acme.'
        )
        assertStringIncludes(run.stderr, '  authz: relation:writer')
      }
    )
  )
})

Deno.test('renderApiPublish <url> - a 422 exits 1 and prints the hub message', async () => {
  await withTerminal(() =>
    withFetch(
      () => json({ message: 'this URL is already a source of the API' }, 422),
      async () => {
        const run = await withCapturedExit(() => renderApiPublish(SET_RENDER))
        assertEquals(run.exitCode, 1)
        assertStringIncludes(run.stderr, 'this URL is already a source of the API')
      }
    )
  )
})

Deno.test('renderApiPublish <url> - a hub that never answers exits 1 as network', async () => {
  await withTerminal(() =>
    withNeverAnsweringFetch(async () => {
      // The real timeout is 120 s: stub it so the request ends at once.
      const originalTimeout = AbortSignal.timeout
      AbortSignal.timeout = () => originalTimeout.call(AbortSignal, 10)
      try {
        const run = await withCapturedExit(() =>
          renderApiPublish({ ...SET_RENDER, jsonFlag: true })
        )
        assertEquals(run.exitCode, 1)
        assertEquals(JSON.parse(run.stdout).code, 'network')
      } finally {
        AbortSignal.timeout = originalTimeout
      }
    })
  )
})

for (const [label, args, flag] of [
  ['no <url>', { ...SET_RENDER, input: undefined }, '<file|url>'],
  ['no API', { ...SET_RENDER, api: undefined }, '<@account/slug>'],
  ['a bad --api', { ...SET_RENDER, api: 'acme' }, '--api']
] as const) {
  Deno.test(`renderApiPublish <url> - ${label} exits 2 and sends no request`, async () => {
    const calls: Call[] = []
    await withTerminal(() =>
      withFetch(
        call => {
          calls.push(call)
          return json(apiSource())
        },
        async () => {
          const run = await withCapturedExit(() => renderApiPublish(args))
          assertEquals(run.exitCode, 2)
          assertStringIncludes(run.stderr, flag)
        }
      )
    )
    assertEquals(calls, [])
  })
}

const SOURCE_RENDER = { api: '@acme/pets', token: undefined, env: undefined }

Deno.test('renderApiSource - no live source exits 0 and prints the set command', async () => {
  await withTerminal(() =>
    withFetch(
      () => json({ sources: [uploadSource] }),
      async () => {
        const run = await withCapturedExit(() => renderApiSource(SOURCE_RENDER))
        assertEquals(run.exitCode, 0)
        assertStringIncludes(run.stdout, '@acme/pets has no live source')
        assertStringIncludes(run.stdout, 'skmtc api @acme/pets publish <url>')
      }
    )
  )
})

Deno.test('renderApiSource - a live source prints its URL, last check and result', async () => {
  await withTerminal(() =>
    withFetch(
      () => json({ sources: [uploadSource, apiSource({ lastStatus: 'unchanged' })] }),
      async () => {
        const run = await withCapturedExit(() => renderApiSource(SOURCE_RENDER))
        assertEquals(run.exitCode, 0)
        assertStringIncludes(run.stdout, `@acme/pets follows ${URL_INPUT}`)
        assertStringIncludes(run.stdout, 'last checked: 2026-12-07T10:00:00.000Z (unchanged)')

        const asJson = await withCapturedExit(() =>
          renderApiSource({ ...SOURCE_RENDER, jsonFlag: true })
        )
        assertEquals(JSON.parse(asJson.stdout), {
          type: 'source',
          api: { account: 'acme', slug: 'pets' },
          source: {
            url: URL_INPUT,
            lastCheckedAt: '2026-12-07T10:00:00.000Z',
            lastStatus: 'unchanged',
            lastError: null
          },
          origin: 'https://api.skmtc.dev'
        })
      }
    )
  )
})

Deno.test('renderApiSource - a 404 exits 1 with its message', async () => {
  await withTerminal(() =>
    withFetch(
      () => json({ message: 'Not found' }, 404),
      async () => {
        const run = await withCapturedExit(() =>
          renderApiSource({ ...SOURCE_RENDER, jsonFlag: true })
        )
        assertEquals(run.exitCode, 1)
        assertEquals(
          JSON.parse(run.stdout).message,
          'API @acme/pets not found, or you cannot see it.'
        )
      }
    )
  )
})

Deno.test('renderApiSource - a hub that never answers exits 1 as network', async () => {
  await withTerminal(() =>
    withNeverAnsweringFetch(async () => {
      const originalTimeout = AbortSignal.timeout
      AbortSignal.timeout = () => originalTimeout.call(AbortSignal, 10)
      try {
        const run = await withCapturedExit(() =>
          renderApiSource({ ...SOURCE_RENDER, jsonFlag: true })
        )
        assertEquals(run.exitCode, 1)
        assertEquals(JSON.parse(run.stdout).code, 'network')
      } finally {
        AbortSignal.timeout = originalTimeout
      }
    })
  )
})

Deno.test('printApiPublishResult - text of a source failure prints each detail and the request id', async () => {
  const run = await withCapturedExit(() => {
    printApiPublishResult(
      {
        type: 'failed',
        code: 'not-live',
        status: 200,
        message: 'm',
        requestId: 'rq-1',
        details: [{ field: 'authz', message: 'scope:write:catalog' }],
        origin: BASE.origin,
        env: BASE.env
      },
      { format: 'text' }
    )
    return Promise.resolve()
  })
  assertStringIncludes(run.stderr, 'authz: scope:write:catalog')
  assertStringIncludes(run.stderr, 'request id: rq-1')
})

// --- the command line: skmtc api <@account/slug> source, and its hidden source <url> -----

Deno.test('skmtc api @acme/pets source - prints the live source, read only', async () => {
  const calls: Call[] = []
  await withTerminal(() =>
    withFetch(
      call => {
        calls.push(call)
        return json({ sources: [uploadSource, apiSource()] })
      },
      async () => {
        const run = await withCapturedExit(() => parseApiCli(['api', '@acme/pets', 'source']))
        assertEquals(run.exitCode, 0)
        assertStringIncludes(run.stdout, `@acme/pets follows ${URL_INPUT}`)
      }
    )
  )
  assertEquals(
    calls.map(call => [call.method ?? 'GET', call.url]),
    [['GET', 'https://api.skmtc.dev/v1/apis/acme/pets']]
  )
})

Deno.test('skmtc api @acme/pets source <url> - makes <url> the live source', async () => {
  const calls: Call[] = []
  await withTerminal(() =>
    withFetch(
      call => {
        calls.push(call)
        return json(apiSource())
      },
      async () => {
        const run = await withCapturedExit(() =>
          parseApiCli(['api', '@acme/pets', 'source', URL_INPUT, '--token', 'pat-123'])
        )
        assertEquals(run.exitCode, 0)
        assertStringIncludes(run.stdout, `@acme/pets now follows ${URL_INPUT}`)
      }
    )
  )
  assertEquals(
    calls.map(call => [call.method, call.url, call.authorization, call.body]),
    [
      [
        'POST',
        'https://api.skmtc.dev/v1/apis/acme/pets/sources',
        'Bearer pat-123',
        { url: URL_INPUT, refetchEnabled: true }
      ]
    ]
  )
})

Deno.test('skmtc api source set <url> --api @acme/pets - the old form still sets the live source', async () => {
  const calls: Call[] = []
  await withTerminal(() =>
    withFetch(
      call => {
        calls.push(call)
        return json(apiSource())
      },
      async () => {
        const run = await withCapturedExit(() =>
          parseApiCli([
            'api',
            'source',
            'set',
            URL_INPUT,
            '--api',
            '@acme/pets',
            '--token',
            'pat-123'
          ])
        )
        assertEquals(run.exitCode, 0)
        assertStringIncludes(run.stdout, `@acme/pets now follows ${URL_INPUT}`)
      }
    )
  )
  assertEquals(
    calls.map(call => [call.method, call.url]),
    [['POST', 'https://api.skmtc.dev/v1/apis/acme/pets/sources']]
  )
})

Deno.test('skmtc api @acme source - an API that is not @account/slug gets the --api error and sends no request', async () => {
  const calls: Call[] = []
  await withTerminal(() =>
    withFetch(
      call => {
        calls.push(call)
        return json(apiSource())
      },
      async () => {
        const viaRef = await withCapturedExit(() => parseApiCli(['api', '@acme', 'source']))
        const viaOption = await withCapturedExit(() =>
          parseApiCli(['api', 'source', '--api', '@acme'])
        )
        assertEquals(viaRef.exitCode, 2)
        assertStringIncludes(viaRef.stderr, 'invalid --api "@acme" — expected @account/slug')
        assertEquals(viaRef, viaOption)
      }
    )
  )
  assertEquals(calls, [])
})
