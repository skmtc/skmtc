import { assertEquals, assertStringIncludes } from '@std/assert'
import { printPromoteResult, renderPromote } from '@/commands/promote.tsx'
import { writeStoredAuth } from '@/lib/hub-token.ts'
import type { PromoteHeadlessResult } from '@/lib/promote-headless.ts'
import { shouldSkipRegistryCheck } from '@/lib/registry-check.ts'
import { withEnv } from '@/tests/mocks/env.mock.ts'
import { type CapturedRun, withCapturedExit } from '@/tests/mocks/exit.mock.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { createMockProject } from '@/tests/mocks/project.mock.ts'
import { createMockSkmtcRoot } from '@/tests/mocks/skmtc-root.mock.ts'
import {
  type HubAnswers,
  type HubCall,
  makeStackProject,
  toJsonResponse,
  toStackServer,
  withStackHub
} from '@/tests/mocks/stack-hub.mock.ts'

type RunOptions = {
  answers?: HubAnswers
  /** `--version`; 3.0.1 when the key is absent. */
  version?: string
  token?: string
  /** `$SKMTC_HUB_TOKEN`. */
  envToken?: string
  /** The token in the temporary home's `auth.json`. */
  storedToken?: string
  /** An expired stored login, which a token lookup would refresh. */
  expired?: boolean
  denoJson?: Record<string, unknown>
  json?: boolean
}

/** Run `skmtc promote my-api` in strict mode, with a home folder of its own. */
const runPromote = async (options: RunOptions): Promise<CapturedRun & { calls: HubCall[] }> => {
  const { answers = {}, token, envToken, storedToken, expired, denoJson, json = true } = options
  const version = 'version' in options ? options.version : '3.0.1'
  await using project = await makeStackProject(denoJson)
  const manager = createMockManager()
  const mockProject = createMockProject(manager, { name: 'my-api' })
  mockProject.toPath = () => project.projectPath
  const skmtcRoot = createMockSkmtcRoot(manager, { projects: [mockProject] })

  const home = await Deno.makeTempDir({ prefix: 'skmtc-promote-test-' })
  try {
    return await withEnv(
      {
        HOME: home,
        USERPROFILE: home,
        SKMTC_HUB_TOKEN: envToken,
        SKMTC_ENV: undefined,
        SKMTC_API_ORIGIN: undefined
      },
      async () => {
        if (storedToken) {
          writeStoredAuth({
            env: 'production',
            token: storedToken,
            ...(expired ? { refreshToken: 'made-up-refresh', expiresAt: 0 } : {})
          })
        }
        const runs: CapturedRun[] = []
        const calls = await withStackHub(answers, async () => {
          runs.push(
            await withCapturedExit(() =>
              renderPromote({
                skmtcRoot,
                projectName: 'my-api',
                token,
                env: undefined,
                version,
                jsonFlag: json,
                noInputFlag: true
              })
            )
          )
        })
        return { ...runs[0], calls }
      }
    )
  } finally {
    await Deno.remove(home, { recursive: true })
  }
}

Deno.test('renderPromote - the token is --token, then $SKMTC_HUB_TOKEN, then the stored login', async () => {
  const sources = { token: 'flag-token', envToken: 'env-token', storedToken: 'stored-token' }
  const toTokens = async (options: RunOptions) =>
    (await runPromote(options)).calls.map(call => call.authorization)

  assertEquals(await toTokens(sources), ['Bearer flag-token', 'Bearer flag-token'])
  assertEquals(await toTokens({ ...sources, token: undefined }), [
    'Bearer env-token',
    'Bearer env-token'
  ])
  assertEquals(await toTokens({ storedToken: 'stored-token' }), [
    'Bearer stored-token',
    'Bearer stored-token'
  ])
})

Deno.test('renderPromote - no token from any source exits 2 before any request', async () => {
  const { exitCode, stderr, calls } = await runPromote({})
  assertEquals(exitCode, 2)
  assertEquals(calls, [])
  assertStringIncludes(stderr, 'missing required argument: --token')
  assertStringIncludes(stderr, 'Run `skmtc login`')
})

for (const version of [undefined, ' ']) {
  Deno.test(`renderPromote - --version ${JSON.stringify(version)} exits 2 with the usage, before any request`, async () => {
    // The project's deno.json has a version, and the stored login needs a
    // refresh: neither is used.
    const { exitCode, stdout, stderr, calls } = await runPromote({
      version,
      storedToken: 'stored-token',
      expired: true
    })
    assertEquals(exitCode, 2)
    assertEquals(stdout, '')
    assertEquals(calls, [])
    assertStringIncludes(stderr, 'missing required argument: --version')
    assertStringIncludes(stderr, 'Usage:   skmtc promote <project> --version <semver>')
  })
}

Deno.test('promote skips the registry check: it never touches JSR', () => {
  assertEquals(shouldSkipRegistryCheck(['promote', 'my-api']), true)
  assertEquals(shouldSkipRegistryCheck(['promote', 'my-api', '--version', '3.0.1']), true)
})

Deno.test('renderPromote --json - a promotion', async () => {
  const { exitCode, stdout } = await runPromote({ token: 'made-up-token' })
  assertEquals(exitCode, 0)
  assertEquals(JSON.parse(stdout), {
    type: 'promoted',
    projectName: 'my-api',
    stack: { account: 'acme', slug: 'my-api' },
    version: '3.0.1',
    server: {
      status: 'active',
      statusReason: null,
      endpointUrl: 'https://acme-my-api.deno.dev/api',
      url: 'https://api.skmtc.dev/v1/stacks/acme/my-api/servers/3.0.1'
    }
  })
})

Deno.test('renderPromote --json - a promoted server that is not active exits 1', async () => {
  const { exitCode, stdout } = await runPromote({
    token: 'made-up-token',
    answers: {
      promote: () =>
        toJsonResponse(toStackServer({ status: 'paused', statusReason: 'stopped' }), 200)
    }
  })
  assertEquals(exitCode, 1)
  assertEquals(JSON.parse(stdout), {
    type: 'promoted-not-active',
    projectName: 'my-api',
    stack: { account: 'acme', slug: 'my-api' },
    version: '3.0.1',
    server: {
      status: 'paused',
      statusReason: 'stopped',
      endpointUrl: 'https://acme-my-api.deno.dev/api',
      url: 'https://api.skmtc.dev/v1/stacks/acme/my-api/servers/3.0.1'
    }
  })
})

const refuse = () => toJsonResponse({ message: 'no' }, 403)

const failures: Record<string, RunOptions> = {
  version: { version: 'production' },
  identity: { denoJson: { name: 'my-api' } },
  server: { answers: { server: refuse } },
  promote: { answers: { promote: refuse } }
}

for (const [stage, options] of Object.entries(failures)) {
  Deno.test(`renderPromote --json - a failure at ${stage} exits 1, and no output has the token`, async () => {
    const { exitCode, stdout, stderr } = await runPromote({ token: 'made-up-token', ...options })
    assertEquals(exitCode, 1)
    const parsed = JSON.parse(stdout)
    assertEquals(Object.keys(parsed), ['type', 'projectName', 'stage', 'reason'])
    assertEquals([parsed.type, parsed.projectName, parsed.stage], ['failed', 'my-api', stage])
    assertEquals(typeof parsed.reason, 'string')
    assertEquals(`${stdout}${stderr}`.includes('made-up-token'), false)
  })
}

Deno.test('renderPromote - the text output of a promotion is on stdout', async () => {
  const { exitCode, stdout, stderr } = await runPromote({ token: 'made-up-token', json: false })
  assertEquals(exitCode, 0)
  assertEquals(stderr, '')
  assertStringIncludes(stdout, 'Promoted acme/my-api@3.0.1: it is now `production`')
})

Deno.test('printPromoteResult - the text output of a failure has the stage and the reason', async () => {
  const result: PromoteHeadlessResult = {
    type: 'failed',
    projectName: 'my-api',
    stage: 'server',
    reason: 'It is paused.'
  }
  const { stdout, stderr } = await withCapturedExit(() =>
    Promise.resolve(printPromoteResult(result, { format: 'text' }))
  )
  assertEquals(stdout, '')
  assertEquals(stderr, 'Promote failed for "my-api" at server:\n  It is paused.')
})
