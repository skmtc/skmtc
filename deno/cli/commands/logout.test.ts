import { assertEquals } from '@std/assert'
import { stub } from '@std/testing/mock'
import { withEnv } from '@/tests/mocks/env.mock.ts'
import {
  HubTokenRejectedError,
  isRejectedLogin,
  readOperatorAuth,
  readStoredAuth,
  toAuthFilePath,
  writeOperatorAuth,
  writeStoredAuth
} from '@/lib/hub-token.ts'
import { logout, renderLogout } from '@/commands/logout.ts'
import { replaceStoredAuth, storeOperatorAuth } from '@/commands/login.tsx'
import { DeviceLoginError } from '@/lib/device-login.ts'
import { operatorJwt } from '@/tests/mocks/jwt.mock.ts'
import { withCapturedExit } from '@/tests/mocks/exit.mock.ts'

const withTempHome = async (fn: () => Promise<void>): Promise<void> => {
  const home = Deno.makeTempDirSync({ prefix: 'skmtc-logout-test-' })
  try {
    await withEnv({ HOME: home, SKMTC_HUB_TOKEN: undefined, SKMTC_ENV: undefined }, fn)
  } finally {
    Deno.removeSync(home, { recursive: true })
  }
}

const oauthLogin = {
  env: 'local' as const,
  token: 'access',
  refreshToken: 'refresh-1',
  expiresAt: 1
}

Deno.test('logout - revokes the refresh token at identity, then deletes the file', async () => {
  await withTempHome(async () => {
    writeStoredAuth(oauthLogin)
    const requests: { url: string; fields: Record<string, string> }[] = []
    const fetchStub = stub(globalThis, 'fetch', (input, init) => {
      const body = init?.body
      requests.push({
        url: String(input),
        fields: body instanceof URLSearchParams ? Object.fromEntries(body) : {}
      })
      return Promise.resolve(new Response(null, { status: 200 }))
    })

    try {
      assertEquals(await logout(), { removed: true, revoked: 'revoked' })
      assertEquals(requests, [
        {
          url: 'https://skmtc.co.uk/api/auth/oauth2/revoke',
          fields: { token: 'refresh-1', token_type_hint: 'refresh_token', client_id: 'skmtc-cli' }
        }
      ])
      assertEquals(readStoredAuth(), null)
    } finally {
      fetchStub.restore()
    }
  })
})

// A logout must always end the local login, even when identity cannot be
// reached; the command then tells the user to revoke in the hub.
Deno.test('logout - deletes the file when the revoke fails', async () => {
  await withTempHome(async () => {
    writeStoredAuth(oauthLogin)
    const fetchStub = stub(globalThis, 'fetch', () => Promise.reject(new Error('offline')))

    try {
      assertEquals(await logout(), { removed: true, revoked: 'failed' })
      assertEquals(readStoredAuth(), null)
    } finally {
      fetchStub.restore()
    }
  })
})

Deno.test('logout - a stored PAT is deleted without a request', async () => {
  await withTempHome(async () => {
    writeStoredAuth({ env: 'production', token: 'skmtc_pat' })
    const fetchStub = stub(globalThis, 'fetch', () => Promise.reject(new Error('no request')))

    try {
      assertEquals(await logout(), { removed: true, revoked: 'not-applicable' })
      assertEquals(fetchStub.calls.length, 0)
    } finally {
      fetchStub.restore()
    }
  })
})

// Identity cannot revoke a JWT access token, and an operator token is only that.
Deno.test('logout - an operator token alone is deleted and reported as not revocable', async () => {
  await withTempHome(async () => {
    const expiresAt = Date.now() + 60_000
    writeOperatorAuth({ env: 'local', token: 'operator', expiresAt })
    const fetchStub = stub(globalThis, 'fetch', () => Promise.reject(new Error('no request')))

    try {
      assertEquals(await logout(), {
        removed: true,
        revoked: 'not-revocable',
        operatorUntil: expiresAt
      })
      assertEquals(fetchStub.calls.length, 0)
      assertEquals(readOperatorAuth(), null)
    } finally {
      fetchStub.restore()
    }
  })
})

Deno.test('logout - with both stored, revokes the everyday sign-in and deletes both', async () => {
  await withTempHome(async () => {
    const expiresAt = Date.now() + 60_000
    writeStoredAuth(oauthLogin)
    writeOperatorAuth({ env: 'local', token: 'operator', expiresAt })
    const revoked: (string | null)[] = []
    const fetchStub = stub(globalThis, 'fetch', (_input, init) => {
      const body = init?.body
      if (body instanceof URLSearchParams) revoked.push(body.get('token'))
      return Promise.resolve(new Response(null, { status: 200 }))
    })

    try {
      assertEquals(await logout(), {
        removed: true,
        revoked: 'revoked',
        operatorUntil: expiresAt
      })
      // The operator token is never sent to the revoke endpoint.
      assertEquals(revoked, ['refresh-1'])
      assertEquals([readStoredAuth(), readOperatorAuth()], [null, null])
    } finally {
      fetchStub.restore()
    }
  })
})

// The trap: `logout()` returns the time, and the command must print it too.
Deno.test('logout --json - has operatorUntil when a valid operator token was deleted, and not otherwise', async () => {
  await withTempHome(async () => {
    const expiresAt = Date.now() + 60_000
    writeStoredAuth({ env: 'local', token: 'skmtc_pat' })
    writeOperatorAuth({ env: 'local', token: 'operator', expiresAt })

    const withOperator = await withCapturedExit(() => renderLogout({ jsonFlag: true }))
    writeStoredAuth({ env: 'local', token: 'skmtc_pat' })
    const without = await withCapturedExit(() => renderLogout({ jsonFlag: true }))

    assertEquals(JSON.parse(withOperator.stdout), {
      type: 'logged-out',
      removed: true,
      revoked: 'not-applicable',
      operatorUntil: expiresAt
    })
    assertEquals(JSON.parse(without.stdout), {
      type: 'logged-out',
      removed: true,
      revoked: 'not-applicable'
    })
  })
})

// Replacing a login must end the old grant too, or a copy of the old file
// keeps a working refresh token.
Deno.test('replaceStoredAuth - revokes the replaced sign-in', async () => {
  await withTempHome(async () => {
    writeStoredAuth(oauthLogin)
    const revoked: string[] = []
    const fetchStub = stub(globalThis, 'fetch', (input, init) => {
      const body = init?.body
      if (body instanceof URLSearchParams) revoked.push(`${String(input)} ${body.get('token')}`)
      return Promise.resolve(new Response(null, { status: 200 }))
    })

    try {
      await replaceStoredAuth({ env: 'production', token: 'skmtc_pat' })
      assertEquals(revoked, ['https://skmtc.co.uk/api/auth/oauth2/revoke refresh-1'])
      assertEquals(readStoredAuth(), { env: 'production', token: 'skmtc_pat' })
    } finally {
      fetchStub.restore()
    }
  })
})

// A CLI before the `operator` entry stored the operator token as the login.
// A new everyday login moves it to `operator`; it is not replaced, so nothing is reported.
Deno.test(
  'replaceStoredAuth - an operator token at the top level moves to the operator entry',
  async () => {
    await withTempHome(async () => {
      const operator = { env: 'local' as const, token: operatorJwt(), expiresAt: Date.now() + 60_000 }
      Deno.mkdirSync(toAuthFilePath().replace(/auth\.json$/, ''), {
        recursive: true
      })
      Deno.writeTextFileSync(toAuthFilePath(), JSON.stringify(operator))
      const fetchStub = stub(globalThis, 'fetch', () => Promise.reject(new Error('no request')))
      const errors: string[] = []
      const errorStub = stub(console, 'error', (message: string) => {
        errors.push(message)
      })

      try {
        await replaceStoredAuth({ env: 'local', token: 'skmtc_pat' })
        assertEquals(fetchStub.calls.length, 0)
        assertEquals(errors, [])
        assertEquals(JSON.parse(Deno.readTextFileSync(toAuthFilePath())), {
          env: 'local',
          token: 'skmtc_pat',
          operator
        })
      } finally {
        errorStub.restore()
        fetchStub.restore()
      }
    })
  }
)

// Identity cannot revoke an operator token, so the user learns until when the old one works.
Deno.test(
  'storeOperatorAuth - a replaced valid operator token is reported, and nothing is revoked',
  async () => {
    await withTempHome(async () => {
      writeStoredAuth(oauthLogin)
      writeOperatorAuth({
        env: 'local',
        token: 'operator-1',
        expiresAt: Date.now() + 60_000
      })
      const fetchStub = stub(globalThis, 'fetch', () => Promise.reject(new Error('no request')))
      const errors: string[] = []
      const errorStub = stub(console, 'error', (message: string) => {
        errors.push(message)
      })

      try {
        await storeOperatorAuth({
          env: 'local',
          token: 'operator-2',
          expiresAt: Date.now() + 120_000
        })
        assertEquals(fetchStub.calls.length, 0)
        assertEquals(errors.length, 1)
        assertEquals(errors[0].startsWith('The replaced operator token cannot be revoked.'), true)
        assertEquals(readStoredAuth(), oauthLogin)
        assertEquals(readOperatorAuth()?.token, 'operator-2')
      } finally {
        errorStub.restore()
        fetchStub.restore()
      }
    })
  }
)

Deno.test('isRejectedLogin - only a refused token or grant tells the user to log out', () => {
  assertEquals(
    [
      isRejectedLogin(new HubTokenRejectedError(401, 'unauthorized')),
      isRejectedLogin(new DeviceLoginError('invalid_grant', 'revoked')),
      isRejectedLogin(new DeviceLoginError('unavailable', 'offline')),
      isRejectedLogin(new Error('token validation failed (503)')),
      isRejectedLogin(new TypeError('offline'))
    ],
    [true, true, false, false, false]
  )
})
