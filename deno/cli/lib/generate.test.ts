import { assertEquals } from '@std/assert'
import { existsSync } from '@std/fs/exists'
import { join } from '@std/path/join'
import { stub } from '@std/testing/mock'
import type { ManifestContent } from '@skmtc/core/Manifest'
import type { LogLine } from '@skmtc/core/LogLine'
import type { ClientSettings } from '@skmtc/core/Settings'
import { GenerateArtifacts } from '@/lib/generate-artifacts.ts'
import { generate } from '@/lib/generate.ts'
import type { GenerateResponse } from '@/types/generateResponse.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { createMockProject } from '@/tests/mocks/project.mock.ts'
import { createMockSkmtcRoot } from '@/tests/mocks/skmtc-root.mock.ts'

const manifest: ManifestContent = {
  deploymentId: 'd',
  traceId: 't',
  spanId: 's',
  files: {},
  previews: {},
  results: {},
  parseIssues: [],
  startAt: 0,
  endAt: 1
}

const errorLine: LogLine = {
  seq: 0,
  level: 'ERROR',
  trail: 't:s:generate:ops:/pets:get:variant:main',
  message: 'pets transform failed',
  time: 1
}

/** Runs the interactive `generate` against a worker result of `response`. */
const generateWith = async (
  manifestPath: string,
  response: GenerateResponse,
  countTokens?: boolean,
  clientSettings?: ClientSettings
) => {
  const manager = createMockManager()
  const project = Object.assign(createMockProject(manager), { toManifestPath: () => manifestPath })
  const workerStub = stub(GenerateArtifacts, 'generateWithWorker', () => Promise.resolve(response))

  try {
    return await generate({
      project,
      bundlePath: 'bundle.js',
      skmtcRoot: createMockSkmtcRoot(manager, { projects: [project] }),
      schemaContents: '{}',
      fileType: 'json',
      clientSettings,
      countTokens,
      // These tests are about the run. The schema of the config has its own.
      syncConfigSchemaFn: () => Promise.resolve({ type: 'unavailable', reason: 'not in this test' })
    })
  } finally {
    workerStub.restore()
  }
}

Deno.test('generate - writes logs.ndjson beside manifest.json, and removes it without logs', async () => {
  const settingsPath = Deno.makeTempDirSync()
  const manifestPath = join(settingsPath, 'manifest.json')
  const logLinesPath = join(settingsPath, 'logs.ndjson')

  try {
    await generateWith(manifestPath, { artifacts: {}, manifest, logs: [errorLine] })

    assertEquals(Deno.readTextFileSync(logLinesPath), `${JSON.stringify(errorLine)}\n`)

    // A bundle that pins an older core returns no `logs`.
    await generateWith(manifestPath, { artifacts: {}, manifest })

    assertEquals(existsSync(logLinesPath), false)
  } finally {
    Deno.removeSync(settingsPath, { recursive: true })
  }
})

Deno.test('generate - counts tokens only with countTokens', async () => {
  const settingsPath = Deno.makeTempDirSync()
  const manifestPath = join(settingsPath, 'manifest.json')
  // No artifacts, so nothing is written: the count is then 0, still a number.
  const response = { artifacts: {}, manifest }

  try {
    const uncounted = await generateWith(manifestPath, response)
    const counted = await generateWith(manifestPath, response, true)

    assertEquals('tokens' in uncounted, false)
    assertEquals(typeof counted.tokens, 'number')
  } finally {
    Deno.removeSync(settingsPath, { recursive: true })
  }
})

Deno.test('generate - settings.format writes formatted files, as generateLocal does', async () => {
  const root = await Deno.realPath(await Deno.makeTempDir())
  const settingsPath = join(root, '.skmtc', 'demo', '.settings')
  Deno.mkdirSync(settingsPath, { recursive: true })
  const previousCwd = Deno.cwd()
  Deno.chdir(root)

  const path = 'src/a.generated.ts'
  const response: GenerateResponse = {
    artifacts: { [path]: 'export type A = {id: string}' },
    manifest: {
      ...manifest,
      files: { [path]: { destinationPath: '@/a.generated.ts', lines: 1, characters: 28 } }
    }
  }

  try {
    await generateWith(join(settingsPath, 'manifest.json'), response, false, { basePath: 'src', format: [{ formatter: 'oxfmt' }] })
    assertEquals(Deno.readTextFileSync(join(root, path)), 'export type A = { id: string };\n')
  } finally {
    Deno.chdir(previousCwd)
    Deno.removeSync(root, { recursive: true })
  }
})
