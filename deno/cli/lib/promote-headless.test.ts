import { assert, assertEquals, assertStringIncludes } from '@std/assert'
import {
  PROMOTE_TIMEOUT_MS,
  promoteHeadless,
  type PromoteHeadlessResult,
  toPromotedLines,
  toPromoteExitCode
} from '@/lib/promote-headless.ts'
import { neverAnswer, recordTimeouts, stallBody } from '@/tests/mocks/never-answering-fetch.mock.ts'
import {
  type HubAnswers,
  type HubCall,
  makeStackProject,
  toJsonResponse,
  toStackServer,
  withStackHub
} from '@/tests/mocks/stack-hub.mock.ts'

const SERVER = '/v1/stacks/acme/my-api/servers/3.0.1'
const READ = `GET ${SERVER}`
const PROMOTE = `POST ${SERVER}/promote`

const SAFE_AGAIN =
  'The promotion of version 3.0.1 may have happened. It is safe to run ' +
  '`skmtc promote my-api --version 3.0.1` again: it promotes the same version. But if ' +
  'somebody promoted another version in the meantime, the new run also undoes that promotion.'

type RunOptions = Partial<Parameters<typeof promoteHeadless>[0]> & {
  denoJson?: Record<string, unknown>
}

/** Promote 3.0.1 of `@acme/my-api` against a fake hub. */
const runPromote = async (
  answers: HubAnswers,
  { denoJson, ...options }: RunOptions = {}
): Promise<{ result: PromoteHeadlessResult; calls: HubCall[]; requests: string[] }> => {
  await using project = await makeStackProject(denoJson)
  const results: PromoteHeadlessResult[] = []
  const calls = await withStackHub(answers, async () => {
    results.push(
      await promoteHeadless({
        skmtcRoot: project.skmtcRoot,
        projectName: 'my-api',
        token: 'pat-123',
        origin: 'https://hub.test',
        version: '3.0.1',
        ...options
      })
    )
  })
  return { result: results[0], calls, requests: calls.map(call => `${call.method} ${call.path}`) }
}

const toFailed = (result: PromoteHeadlessResult) => {
  if (result.type !== 'failed') throw new Error(`expected a failure, got ${result.type}`)
  assertEquals(toPromoteExitCode(result), 1)
  return result
}

const toPromoted = (result: PromoteHeadlessResult) => {
  if (result.type === 'failed') throw new Error(`expected a promotion: ${result.reason}`)
  return result
}

Deno.test('promoteHeadless - an active server is read, then promoted with no body', async () => {
  const { result, calls, requests } = await runPromote({})

  assertEquals(requests, [READ, PROMOTE])
  assertEquals(calls[1].body, undefined)
  assertEquals(
    calls.map(call => call.authorization),
    ['Bearer pat-123', 'Bearer pat-123']
  )
  assertEquals(result.type, 'promoted')
  assertEquals(toPromoteExitCode(result), 0)
})

Deno.test('promoteHeadless - each request has the short timeout', async () => {
  const timeouts = await recordTimeouts(() => runPromote({}))
  assertEquals(timeouts, [PROMOTE_TIMEOUT_MS, PROMOTE_TIMEOUT_MS])
  assertEquals(PROMOTE_TIMEOUT_MS, 20_000)
})

for (const status of ['deploying', 'idle', 'paused', 'error']) {
  Deno.test(`promoteHeadless - a server that is ${status} is not promoted`, async () => {
    const { result, requests } = await runPromote({
      server: () => toJsonResponse(toStackServer({ status, statusReason: 'why it is so' }), 200)
    })

    assertEquals(requests, [READ])
    const failed = toFailed(result)
    assertEquals(failed.stage, 'server')
    assertEquals(
      failed.reason,
      `The stack server of version 3.0.1 is \`${status}\`, not \`active\`. ` +
        'Reason: why it is so. This run promoted nothing.'
    )
  })
}

Deno.test('promoteHeadless - a 404 on the read gives the deploy --existing command', async () => {
  const { result, requests } = await runPromote(
    { server: () => toJsonResponse({ message: 'No server', requestId: 'req-1' }, 404) },
    { envFlag: 'staging' }
  )

  assertEquals(requests, [READ])
  const failed = toFailed(result)
  assertEquals(failed.stage, 'server')
  assertEquals(
    failed.reason,
    'Version 3.0.1 has no stack server (404): No server. (request id: req-1) If the ' +
      'version is stored, deploy it with `skmtc deploy my-api --version 3.0.1 --existing --env staging`. ' +
      'This run promoted nothing.'
  )
})

for (const status of [401, 403]) {
  const refuse = () => toJsonResponse({ message: 'refused here', requestId: 'req-9' }, status)

  Deno.test(`promoteHeadless - a ${status} on the read names read:catalog and sends no POST`, async () => {
    const { result, requests } = await runPromote({ server: refuse })

    assertEquals(requests, [READ])
    const failed = toFailed(result)
    assertEquals(failed.stage, 'server')
    assertEquals(
      failed.reason,
      `The hub refused to read the stack server of version 3.0.1 (${status}): refused here. ` +
        '(request id: req-9) The token needs the `read:catalog` scope to read the server ' +
        '(`write:catalog` includes it), and its account needs the `reader` role on the stack. ' +
        'This run promoted nothing.'
    )
  })

  Deno.test(`promoteHeadless - a ${status} on the promotion names write:releases`, async () => {
    const { result, requests } = await runPromote({ promote: refuse })

    assertEquals(requests, [READ, PROMOTE])
    const failed = toFailed(result)
    assertEquals(failed.stage, 'promote')
    assertEquals(
      failed.reason,
      `The hub refused to promote version 3.0.1 (${status}): refused here. ` +
        '(request id: req-9) The token needs the `write:releases` scope to promote, and its ' +
        'account needs the `writer` role on the stack. This run promoted nothing.'
    )
  })
}

for (const status of [404, 409]) {
  Deno.test(`promoteHeadless - a ${status} on the promotion gives the hub's reason`, async () => {
    const { result } = await runPromote({
      promote: () => toJsonResponse({ message: 'Not possible' }, status)
    })

    const failed = toFailed(result)
    assertEquals(failed.stage, 'promote')
    assertEquals(
      failed.reason,
      `The hub refused to promote version 3.0.1 (${status}): Not possible. ` +
        'This run promoted nothing.'
    )
  })
}

const failedReads: Record<string, NonNullable<HubAnswers['server']>> = {
  'a timeout': neverAnswer,
  'a stalled body': init => stallBody(200, init),
  'a network error': () => Promise.reject(new TypeError('connection reset')),
  'a 503': () => toJsonResponse({ message: 'try later' }, 503),
  'a reply that is not JSON': () => new Response('<html>', { status: 200 }),
  'an unknown status': () => toJsonResponse(toStackServer({ status: 'new' }), 200)
}

for (const [name, server] of Object.entries(failedReads)) {
  Deno.test(`promoteHeadless - ${name} on the read sends no POST and promoted nothing`, async () => {
    const { result, requests } = await runPromote({ server }, { timeoutMs: 10 })

    assertEquals(requests, [READ])
    const failed = toFailed(result)
    assertEquals(failed.stage, 'server')
    assertStringIncludes(failed.reason, 'This run promoted nothing.')
  })
}

const unconfirmed: Record<string, NonNullable<HubAnswers['promote']>> = {
  'the hub did not answer within 0.01 s.': neverAnswer,
  'cannot reach the hub at https://hub.test: connection reset.': () =>
    Promise.reject(new TypeError('connection reset')),
  'the hub answered 502: the hub gave no reason.': () =>
    new Response('<html>bad gateway</html>', { status: 502 }),
  'the hub answered 200 with an unexpected payload.': () => new Response('ok', { status: 200 })
}

for (const [cause, promote] of Object.entries(unconfirmed)) {
  Deno.test(`promoteHeadless - not confirmed, with one POST: ${cause}`, async () => {
    const { result, requests } = await runPromote({ promote }, { timeoutMs: 10 })

    assertEquals(requests, [READ, PROMOTE])
    const failed = toFailed(result)
    assertEquals(failed.stage, 'promote')
    assertEquals(failed.reason, `promotion not confirmed: ${cause} ${SAFE_AGAIN}`)
  })
}

Deno.test('promoteHeadless - a stalled reply to the promotion is not confirmed', async () => {
  const { result, requests } = await runPromote(
    { promote: init => stallBody(200, init) },
    { timeoutMs: 10 }
  )

  assertEquals(requests, [READ, PROMOTE])
  assertStringIncludes(
    toFailed(result).reason,
    'promotion not confirmed: the hub did not answer within'
  )
})

const CANCEL_TIMEOUT_MS = 2_000

/** The cancel ended the run: the timeout, which gives the same message, did not. */
const assertBeforeTimeout = (startedAt: number): void => {
  const elapsed = performance.now() - startedAt
  assert(elapsed < CANCEL_TIMEOUT_MS / 2, `the run ended after ${elapsed} ms`)
}

const canceledReads: Record<string, (cancel: AbortController) => HubAnswers['server']> = {
  'during the read': cancel => init => {
    queueMicrotask(() => cancel.abort())
    return neverAnswer(init)
  },
  'during the reply to the read': cancel => init => {
    setTimeout(() => cancel.abort(), 5)
    return stallBody(200, init)
  },
  // This reply does not look at the signal, so only the check before the POST stops the run.
  'when the read is complete': cancel => () => {
    cancel.abort()
    return toJsonResponse(toStackServer(), 200)
  }
}

for (const [moment, toServer] of Object.entries(canceledReads)) {
  Deno.test(`promoteHeadless - a cancel ${moment} sends no POST`, async () => {
    const cancel = new AbortController()
    const startedAt = performance.now()
    const { result, requests } = await runPromote(
      { server: toServer(cancel) },
      { cancelSignal: cancel.signal, timeoutMs: CANCEL_TIMEOUT_MS }
    )
    assertBeforeTimeout(startedAt)

    assertEquals(requests, [READ])
    const failed = toFailed(result)
    assertEquals(failed.stage, 'server')
    assertStringIncludes(failed.reason, 'the command was canceled. This run promoted nothing.')
  })
}

const canceledPromotions: Record<string, NonNullable<HubAnswers['promote']>> = {
  'after the POST is sent': neverAnswer,
  'during the reply to the POST': init => stallBody(200, init)
}

for (const [moment, answer] of Object.entries(canceledPromotions)) {
  Deno.test(`promoteHeadless - a cancel ${moment} is not confirmed, with one POST`, async () => {
    const cancel = new AbortController()
    const startedAt = performance.now()
    const { result, requests } = await runPromote(
      {
        promote: init => {
          setTimeout(() => cancel.abort(), 5)
          return answer(init)
        }
      },
      { cancelSignal: cancel.signal, timeoutMs: CANCEL_TIMEOUT_MS }
    )
    assertBeforeTimeout(startedAt)

    assertEquals(requests, [READ, PROMOTE])
    const failed = toFailed(result)
    assertEquals(failed.stage, 'promote')
    assertEquals(
      failed.reason,
      `promotion not confirmed: the command was canceled. ${SAFE_AGAIN}`
    )
  })
}

for (const [route, text] of [
  ['server', 'the hub did not answer within 0.01 s. This run promoted nothing.'],
  ['promote', 'promotion not confirmed: the hub did not answer within 0.01 s.']
]) {
  Deno.test(`promoteHeadless - with a cancel signal, the timeout still ends the request at ${route}`, async () => {
    // Ends the request if the timeout does not, so a missing timeout fails the test.
    const guard = new AbortController()
    const timer = setTimeout(() => guard.abort(), 2_000)
    try {
      const { result } = await runPromote(
        { [route]: neverAnswer },
        { cancelSignal: guard.signal, timeoutMs: 10 }
      )

      const failed = toFailed(result)
      assertEquals(failed.stage, route)
      assertStringIncludes(failed.reason, text)
    } finally {
      clearTimeout(timer)
    }
  })
}

for (const [route, scope] of [
  ['server', 'read:catalog'],
  ['promote', 'write:releases']
]) {
  Deno.test(`promoteHeadless - a 403 at ${route} with a stalled body still names ${scope}`, async () => {
    const { result } = await runPromote(
      { [route]: (init?: RequestInit) => stallBody(403, init) },
      { timeoutMs: 10 }
    )

    const failed = toFailed(result)
    assertEquals(failed.stage, route)
    assertStringIncludes(
      failed.reason,
      "(403): the hub's reason could not be read. The token needs"
    )
    assertStringIncludes(failed.reason, scope)
    assertStringIncludes(failed.reason, 'This run promoted nothing.')
  })
}

Deno.test('promoteHeadless - the suggested command keeps --env', async () => {
  const { result } = await runPromote(
    { promote: () => Promise.reject(new TypeError('reset')) },
    { envFlag: 'staging' }
  )
  assertStringIncludes(
    toFailed(result).reason,
    '`skmtc promote my-api --version 3.0.1 --env staging`'
  )
})

Deno.test('promoteHeadless - a redirect of the promotion is not followed', async () => {
  // A real local server: a stubbed `fetch` follows no redirect.
  const requests: string[] = []
  const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen: () => {} }, request => {
    const { pathname } = new URL(request.url)
    requests.push(`${request.method} ${pathname}`)
    return pathname === `${SERVER}/promote`
      ? new Response(null, { status: 307, headers: { location: '/elsewhere' } })
      : toJsonResponse(toStackServer(), 200)
  })
  try {
    await using project = await makeStackProject()
    const result = await promoteHeadless({
      skmtcRoot: project.skmtcRoot,
      projectName: 'my-api',
      token: 'pat-123',
      origin: `http://127.0.0.1:${server.addr.port}`,
      version: '3.0.1'
    })

    assertEquals(requests, [READ, PROMOTE])
    assertStringIncludes(
      toFailed(result).reason,
      'promotion not confirmed: the hub answered 307'
    )
  } finally {
    await server.shutdown()
  }
})

Deno.test('promoteHeadless - a reply that is not active is promoted-not-active, exit 1', async () => {
  const { result, requests } = await runPromote({
    promote: () => toJsonResponse(toStackServer({ status: 'error', statusReason: 'crashed' }), 200)
  })

  assertEquals(requests, [READ, PROMOTE])
  const promoted = toPromoted(result)
  assertEquals(promoted.type, 'promoted-not-active')
  assertEquals(promoted.server.status, 'error')
  assertEquals(toPromoteExitCode(result), 1)
  assertEquals(toPromotedLines(promoted), [
    'Promoted acme/my-api@3.0.1: it is now `production`, but its stack server is not active',
    '  status: error',
    '  reason: crashed',
    '  url: https://api.skmtc.dev/v1/stacks/acme/my-api/servers/3.0.1',
    '  endpoint: https://acme-my-api.deno.dev/api',
    'To go back, promote the earlier version: ' +
      '`skmtc promote my-api --version <earlier version>`'
  ])
})

Deno.test('toPromotedLines - a promotion names production, the URL and the way back', async () => {
  const { result } = await runPromote({})

  assertEquals(toPromotedLines(toPromoted(result), 'staging'), [
    'Promoted acme/my-api@3.0.1: it is now `production`',
    '  status: active',
    '  url: https://api.skmtc.dev/v1/stacks/acme/my-api/servers/3.0.1',
    '  endpoint: https://acme-my-api.deno.dev/api',
    'To go back, promote the earlier version: ' +
      '`skmtc promote my-api --version <earlier version> --env staging`'
  ])
})

Deno.test('toPromotedLines - an empty reason says that the hub gave none', async () => {
  const { result } = await runPromote({
    promote: () => toJsonResponse(toStackServer({ status: 'paused', statusReason: '' }), 200)
  })
  assertEquals(
    toPromotedLines(toPromoted(result)).includes('  reason: (the hub gave no reason)'),
    true
  )
})

for (const version of ['production', 'latest', '3.0', 'v3.0.1', '']) {
  Deno.test(`promoteHeadless - the version "${version}" fails before any request`, async () => {
    const { result, requests } = await runPromote({}, { version })

    assertEquals(requests, [])
    const failed = toFailed(result)
    assertEquals(failed.stage, 'version')
    assertStringIncludes(failed.reason, 'is not a semver version')
  })
}

for (const name of [undefined, 'my-api']) {
  Deno.test(`promoteHeadless - the stack name ${name} fails before any request`, async () => {
    const { result, requests } = await runPromote({}, { denoJson: { name, version: '3.0.1' } })

    assertEquals(requests, [])
    const failed = toFailed(result)
    assertEquals(failed.stage, 'identity')
    assertStringIncludes(failed.reason, 'set `name` to "@account/slug"')
  })
}

Deno.test('promoteHeadless - the version is one path segment', async () => {
  const { requests } = await runPromote({}, { version: ' 3.0.1-beta.1+build ' })
  const path = '/v1/stacks/acme/my-api/servers/3.0.1-beta.1%2Bbuild'
  assertEquals(requests, [`GET ${path}`, `POST ${path}/promote`])
})

Deno.test('promoteHeadless - a token that fetch quotes in its error is not printed', async () => {
  // The real `fetch` refuses this header value before it sends anything.
  await using project = await makeStackProject()
  const result = await promoteHeadless({
    skmtcRoot: project.skmtcRoot,
    projectName: 'my-api',
    token: 'made-up\ntoken',
    origin: 'http://127.0.0.1:1',
    version: '3.0.1'
  })

  const failed = toFailed(result)
  assertEquals(failed.stage, 'server')
  assertStringIncludes(failed.reason, 'Bearer <token>')
  assertEquals(failed.reason.includes('made-up'), false)
})
