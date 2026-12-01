/**
 * Runs interactive `skmtc promote` with Ink's real `render` and `exit`, for
 * `PromoteView.process.test.ts`. Each request goes, with the real `fetch`, to
 * the test's server instead of the hub.
 *
 * Arguments: the scenario, the path of a stack project, and the server's
 * origin. `cancel-GET` and `cancel-POST` press Ctrl-C during that request,
 * and `cancel-after-reply` presses it when the reply to the POST is parsed.
 */

import { PassThrough, Writable } from 'node:stream'
import { render } from 'ink'
import { renderPromote } from '@/commands/promote.tsx'
import type { InkRenderFn } from '@/commands/types.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { createMockProject } from '@/tests/mocks/project.mock.ts'
import { createMockSkmtcRoot } from '@/tests/mocks/skmtc-root.mock.ts'

const [scenario, projectPath, serverOrigin] = Deno.args

/** A terminal's stdin that the scenario types into. */
const stdin = Object.assign(new PassThrough(), {
  isTTY: true,
  setRawMode: () => {},
  ref: () => {},
  unref: () => {}
})

/** A terminal's stdout, on the stdout of this process. */
const stdout = Object.assign(
  new Writable({
    write: (chunk: Uint8Array, _encoding, done) => {
      Deno.stdout.writeSync(chunk)
      done()
    }
  }),
  { isTTY: true, columns: 100, rows: 40 }
)

const originalFetch = globalThis.fetch
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  if (scenario === `cancel-${init?.method ?? 'GET'}`) {
    setTimeout(() => stdin.write('\x03'), 300)
  }
  const response = await originalFetch(
    new URL(new URL(String(input)).pathname, serverOrigin),
    init
  )
  if (scenario === 'cancel-after-reply' && init?.method === 'POST') {
    const readJson = response.json.bind(response)
    // Ink reads this after the run ends, and before React commits the result.
    response.json = async () => {
      const body: unknown = await readJson()
      stdin.write('\x03')
      return body
    }
  }
  return response
}

const manager = createMockManager()
const project = createMockProject(manager, { name: 'my-api' })
project.toPath = () => {
  if (scenario === 'throws') throw new Error('the project cannot be read')
  return projectPath
}

Deno.stdin.isTerminal = () => true
Deno.stdout.isTerminal = () => true

// `interactive`: in CI, Ink would take the path without a terminal.
const renderInTerminal: InkRenderFn = node => render(node, { stdin, stdout, interactive: true })

await renderPromote({
  skmtcRoot: createMockSkmtcRoot(manager, { projects: [project] }),
  projectName: 'my-api',
  token: scenario === 'no-token' ? undefined : 'made-up-token',
  env: undefined,
  version: '3.0.1',
  renderFn: renderInTerminal
})
