import '@/tests/setup.ts'
import { render } from 'ink-testing-library'
import { assertEquals, assertStringIncludes } from '@std/assert'
import { PromoteView } from '@/components/PromoteView.tsx'
import { SkmtcProvider, type SkmtcState } from '@/components/SkmtcContext.tsx'
import type { promoteHeadless, PromoteHeadlessResult } from '@/lib/promote-headless.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { createMockSkmtcRoot } from '@/tests/mocks/skmtc-root.mock.ts'
import { exitCallCount, mockExit, resetMocks } from '@/tests/mocks/ink.mock.ts'

/**
 * Render the view with `runPromote`, and return the last frame and the exit
 * code it set. The code is put back, or Deno fails the test for it.
 */
const renderWith = async (
  runPromote: typeof promoteHeadless
): Promise<{ frame: string; exitCode: number }> => {
  resetMocks()
  const view = {
    page: 'promote' as const,
    projectName: 'my-api',
    token: 'pat-123',
    env: 'staging' as const,
    version: '3.0.1'
  }
  const initialState: SkmtcState = {
    view,
    skmtcRoot: createMockSkmtcRoot(createMockManager(), { projects: [] }),
    interactive: false,
    message: null,
    shortcuts: [],
    generators: []
  }

  const { lastFrame, unmount } = render(
    <SkmtcProvider initialState={initialState} exit={mockExit}>
      <PromoteView view={view} runPromote={runPromote} />
    </SkmtcProvider>
  )
  await new Promise(resolve => setTimeout(resolve, 50))
  // Ink wraps long lines, so compare without the line breaks.
  const frame = (lastFrame() ?? '').replace(/\s+/g, ' ')
  const exitCode = Deno.exitCode
  Deno.exitCode = 0
  unmount()
  return { frame, exitCode }
}

const toPromotion = (
  type: 'promoted' | 'promoted-not-active',
  status: 'active' | 'error'
): PromoteHeadlessResult => ({
  type,
  projectName: 'my-api',
  stack: { account: 'acme', slug: 'my-api' },
  version: '3.0.1',
  server: { status, statusReason: null, endpointUrl: null, url: null }
})

const options = { sanitizeResources: false, sanitizeOps: false }

Deno.test('PromoteView - promotes one time with the view inputs, exit 0', options, async () => {
  const runs: Parameters<typeof promoteHeadless>[0][] = []
  const { frame, exitCode } = await renderWith(args => {
    runs.push(args)
    return Promise.resolve(toPromotion('promoted', 'active'))
  })

  assertEquals(
    runs.map(({ projectName, token, origin, version, envFlag }) => ({
      projectName,
      token,
      origin,
      version,
      envFlag
    })),
    [
      {
        projectName: 'my-api',
        token: 'pat-123',
        origin: 'https://api.skmtc.net',
        version: '3.0.1',
        envFlag: 'staging'
      }
    ]
  )
  assertStringIncludes(frame, 'Promoted acme/my-api@3.0.1: it is now `production`')
  assertStringIncludes(frame, '--env staging')
  assertEquals(exitCode, 0)
  assertEquals(exitCallCount, 1)
})

Deno.test('PromoteView - a promoted server that is not active, exit 1', options, async () => {
  const { frame, exitCode } = await renderWith(() =>
    Promise.resolve(toPromotion('promoted-not-active', 'error'))
  )
  assertStringIncludes(frame, 'but its stack server is not active')
  assertEquals(exitCode, 1)
})

Deno.test('PromoteView - a failure shows the stage and the reason, exit 1', options, async () => {
  const { frame, exitCode } = await renderWith(() =>
    Promise.resolve({
      type: 'failed',
      projectName: 'my-api',
      stage: 'server',
      reason: 'The stack server of version 3.0.1 is `paused`.'
    })
  )
  assertStringIncludes(frame, 'Promote failed for my-api at server')
  assertStringIncludes(frame, 'The stack server of version 3.0.1 is `paused`.')
  assertEquals(exitCode, 1)
  assertEquals(exitCallCount, 1)
})

Deno.test('PromoteView - a thrown error is shown, exit 1', options, async () => {
  const { frame, exitCode } = await renderWith(() =>
    Promise.reject(new Error('Project "my-api" not found'))
  )
  assertStringIncludes(frame, 'Project "my-api" not found')
  assertEquals(exitCode, 1)
  assertEquals(exitCallCount, 1)
})
