import { assertEquals } from '@std/assert'
import { dirname } from '@std/path/dirname'
import { stub } from '@std/testing/mock'
import { withEnv } from '@/tests/mocks/env.mock.ts'
import { withCapturedExit } from '@/tests/mocks/exit.mock.ts'
import { toAuthFilePath, writeOperatorAuth, writeStoredAuth } from '@/lib/hub-token.ts'
import { CLI_SCOPE } from '@/lib/device-login.ts'
import { renderLogin } from '@/commands/login.tsx'
import { everydayJwt, operatorJwt } from '@/tests/mocks/jwt.mock.ts'

const withTempHome = async (fn: () => Promise<void>): Promise<void> => {
  const home = Deno.makeTempDirSync({ prefix: 'skmtc-login-test-' })
  try {
    await withEnv(
      {
        HOME: home,
        SKMTC_HUB_TOKEN: undefined,
        SKMTC_ENV: undefined
      },
      fn
    )
  } finally {
    Deno.removeSync(home, { recursive: true })
  }
}

type Recorded = {
  url: string
  authorization: string | null
  scope: string | null
}

/** Answer `GET /v1/user` with a handle and every other request with a 500; record each one. */
const stubHub = () => {
  const requests: Recorded[] = []
  const fetchStub = stub(globalThis, 'fetch', (input, init) => {
    const body = init?.body
    const url = String(input)
    requests.push({
      url,
      authorization: new Headers(init?.headers).get('authorization'),
      scope: body instanceof URLSearchParams ? body.get('scope') : null
    })
    return Promise.resolve(
      url.endsWith('/v1/user')
        ? new Response(JSON.stringify({ handle: 'ada' }), { status: 200 })
        : new Response('no sign-in in this test', { status: 500 })
    )
  })
  return { requests, restore: () => fetchStub.restore() }
}

const everyday = {
  env: 'local' as const,
  token: 'access-1234',
  refreshToken: 'r1',
  expiresAt: 9e15
}

const toClockTime = (epochMs: number): string =>
  new Date(epochMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  })

// The trap: before #718 nothing said that the stored login was an operator
// login. Now the everyday login is the one reported, with the operator time.
Deno.test(
  'login - with both stored, reports the everyday login and until when the operator token works',
  async () => {
    await withTempHome(async () => {
      const operatorUntil = Date.now() + 30 * 60_000
      writeStoredAuth(everyday)
      writeOperatorAuth({
        env: 'local',
        token: 'operator',
        expiresAt: operatorUntil
      })
      const hub = stubHub()

      try {
        const text = await withCapturedExit(() =>
          renderLogin({ env: undefined, withToken: undefined })
        )
        const json = await withCapturedExit(() =>
          renderLogin({ env: undefined, withToken: undefined, jsonFlag: true })
        )

        assertEquals(text.exitCode, 0)
        assertEquals(
          text.stdout,
          `Logged in as ada on local with operator access until ${toClockTime(
            operatorUntil
          )} (token …1234)`
        )
        assertEquals(JSON.parse(json.stdout), {
          type: 'logged-in',
          env: 'local',
          handle: 'ada',
          operatorUntil
        })
        // The check of the stored login sends the everyday token, never the operator token.
        assertEquals(
          hub.requests.map(request => request.authorization),
          ['Bearer access-1234', 'Bearer access-1234']
        )
      } finally {
        hub.restore()
      }
    })
  }
)

Deno.test('login - an operator token whose hour is over is not reported', async () => {
  await withTempHome(async () => {
    writeStoredAuth(everyday)
    writeOperatorAuth({
      env: 'local',
      token: 'operator',
      expiresAt: Date.now() - 1
    })
    const hub = stubHub()

    try {
      const run = await withCapturedExit(() =>
        renderLogin({ env: undefined, withToken: undefined })
      )

      assertEquals(run.stdout, 'Logged in as ada on local (token …1234)')
    } finally {
      hub.restore()
    }
  })
})

// A CLI before the `operator` entry stored the operator token as the login,
// and a plain `skmtc login` then reported it as the login. It is none: the
// command starts the browser sign-in for the everyday scopes.
Deno.test(
  'login - an operator token at the top level counts as no login: asks for a device code with the everyday scopes',
  async () => {
    await withTempHome(async () => {
      Deno.mkdirSync(dirname(toAuthFilePath()), { recursive: true })
      Deno.writeTextFileSync(
        toAuthFilePath(),
        JSON.stringify({ env: 'local', token: operatorJwt(), expiresAt: Date.now() + 60_000 })
      )
      const hub = stubHub()

      try {
        const run = await withCapturedExit(() =>
          renderLogin({ env: undefined, withToken: undefined })
        )

        // The device code request fails in this test, which ends the command.
        assertEquals(run.exitCode, 1)
        assertEquals(hub.requests.length, 1)
        assertEquals(hub.requests[0].scope, CLI_SCOPE)
        assertEquals(hub.requests[0].url.includes('/v1/user'), false)
      } finally {
        hub.restore()
      }
    })
  }
)

// Identity can answer a browser sign-in with no refresh token. Such a login is
// reported while it is valid, and after its expiry nothing can renew it.
Deno.test('login - a browser sign-in with no refresh token is reported while valid, and signs in again after its expiry', async () => {
  await withTempHome(async () => {
    const token = everydayJwt()
    const hub = stubHub()

    try {
      writeStoredAuth({ env: 'local', token, expiresAt: Date.now() + 60_000 })
      const valid = await withCapturedExit(() => renderLogin({ env: undefined, withToken: undefined }))
      writeStoredAuth({ env: 'local', token, expiresAt: Date.now() - 1 })
      const ended = await withCapturedExit(() => renderLogin({ env: undefined, withToken: undefined }))

      assertEquals(valid.exitCode, 0)
      assertEquals(valid.stdout, `Logged in as ada on local (token …${token.slice(-4)})`)
      // The device code request, which fails in this test.
      assertEquals(ended.exitCode, 1)
      assertEquals(hub.requests[1].scope, CLI_SCOPE)
    } finally {
      hub.restore()
    }
  })
})
