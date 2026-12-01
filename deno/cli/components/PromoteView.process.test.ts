/**
 * Interactive `skmtc promote` in a child process, with Ink's real `exit` and
 * the real `fetch`: what it shows, and the exit status of the process. A
 * mocked `exit` unmounts nothing, and `Deno.exitCode` in the test process is
 * not the status that the process ends with.
 */

import { stripVTControlCharacters } from 'node:util'
import { assert, assertEquals, assertStringIncludes } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { makeStackProject, toJsonResponse, toStackServer } from '@/tests/mocks/stack-hub.mock.ts'

const cliDirectory = fromFileUrl(new URL('..', import.meta.url))

const toDenoDir = async (): Promise<string> => {
  const output = await new Deno.Command(Deno.execPath(), {
    args: ['info', '--json'],
    stdout: 'piped',
    stderr: 'null'
  }).output()
  return JSON.parse(new TextDecoder().decode(output.stdout)).denoDir
}

/** Without terminal codes, and with one space for each line break: Ink wraps long lines. */
const toText = (bytes: Uint8Array): string =>
  stripVTControlCharacters(new TextDecoder().decode(bytes)).replace(/\s+/g, ' ')

const ok = () => toJsonResponse(toStackServer(), 200)

/** An answer that comes after the Ctrl-C, so a run that continues gets it. */
const okLater = async (): Promise<Response> => {
  await new Promise(resolve => setTimeout(resolve, 1_500))
  return ok()
}

type Answers = Partial<Record<string, () => Response | Promise<Response>>>

const runChild = async (scenario: string, answers: Answers = {}) => {
  await using project = await makeStackProject()
  const home = await Deno.makeTempDir({ prefix: 'skmtc-promote-view-test-' })
  const requests: { method: string; at: number }[] = []
  const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen: () => {} }, request => {
    requests.push({ method: request.method, at: performance.now() })
    return (answers[request.method] ?? ok)()
  })
  try {
    const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      args: [
        'run',
        '--allow-all',
        'tests/fixtures/promote-view.child.tsx',
        scenario,
        project.projectPath,
        `http://127.0.0.1:${server.addr.port}`
      ],
      cwd: cliDirectory,
      env: {
        // The cache follows the home folder; keep the parent's.
        DENO_DIR: await toDenoDir(),
        HOME: home,
        USERPROFILE: home,
        SKMTC_HUB_TOKEN: '',
        SKMTC_ENV: '',
        SKMTC_API_ORIGIN: ''
      },
      stdin: 'null',
      stdout: 'piped',
      stderr: 'piped'
    }).output()
    return {
      code,
      stdout: toText(stdout),
      stderr: toText(stderr),
      requests: requests.map(({ method }) => method),
      /** From the last request to the end of the process. */
      endedAfter: performance.now() - (requests.at(-1)?.at ?? 0)
    }
  } finally {
    await server.shutdown()
    await Deno.remove(home, { recursive: true })
  }
}

const refuse = () => toJsonResponse({ message: 'refused here' }, 403)

type Expected = { answers?: Answers; code: number; requests: string[]; text: string }

const shown: Record<string, Expected> = {
  promoted: {
    code: 0,
    requests: ['GET', 'POST'],
    text: 'Promoted acme/my-api@3.0.1: it is now `production`'
  },
  'no-token': { code: 2, requests: [], text: 'Run `skmtc login`' },
  throws: { code: 1, requests: [], text: 'the project cannot be read' },
  'read-refused': {
    answers: { GET: refuse },
    code: 1,
    requests: ['GET'],
    text: 'The token needs the `read:catalog` scope'
  },
  'promotion-refused': {
    answers: { POST: refuse },
    code: 1,
    requests: ['GET', 'POST'],
    text: 'The token needs the `write:releases` scope'
  },
  'not-active': {
    answers: { POST: () => toJsonResponse(toStackServer({ status: 'paused' }), 200) },
    code: 1,
    requests: ['GET', 'POST'],
    text: 'but its stack server is not active'
  },
  'not-confirmed': {
    answers: { POST: () => new Response('bad gateway', { status: 502 }) },
    code: 1,
    requests: ['GET', 'POST'],
    text: 'the new run also undoes that promotion.'
  }
}

for (const [scenario, { answers, code, requests, text }] of Object.entries(shown)) {
  Deno.test(`PromoteView process - ${scenario}: shows the result, exits ${code}`, async () => {
    const run = await runChild(scenario, answers)
    assertStringIncludes(run.stdout, text)
    // Only in the terminal: stderr is for a result that was not rendered.
    assertEquals(run.stderr.includes(text), false)
    assertEquals(run.requests, requests)
    assertEquals(run.code, code)
  })
}

Deno.test('PromoteView process - Ctrl-C before the result is rendered shows it on stderr', async () => {
  const run = await runChild('cancel-after-reply')
  assertEquals(run.requests, ['GET', 'POST'])
  assertStringIncludes(run.stderr, 'Promoted acme/my-api@3.0.1: it is now `production`')
  assertEquals(run.code, 0)
})

const canceled: Record<string, { requests: string[]; text: string }> = {
  GET: {
    requests: ['GET'],
    text: 'the command was canceled. This run promoted nothing.'
  },
  POST: {
    requests: ['GET', 'POST'],
    text: 'promotion not confirmed: the command was canceled.'
  }
}

for (const [method, { requests, text }] of Object.entries(canceled)) {
  Deno.test(`PromoteView process - Ctrl-C during the ${method} says so on stderr, exits 1`, async () => {
    const run = await runChild(`cancel-${method}`, { [method]: okLater })
    assertEquals(run.requests, requests)
    assertStringIncludes(run.stderr, text)
    assertEquals(run.code, 1)
    // Not the 20 s timeout of the request.
    assert(run.endedAfter < 10_000, `the process ended after ${run.endedAfter} ms`)
  })
}
