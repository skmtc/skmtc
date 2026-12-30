import { assertEquals } from '@std/assert'
import { join } from '@std/path/join'
import { renderConfigSchema } from './config-schema.ts'
import type { ConfigSchemaSync } from '@/lib/config-schema.ts'
import { withCapturedExit } from '@/tests/strict-mode-helpers.test.ts'
import { createMockSkmtcRoot } from '@/tests/mocks/skmtc-root.mock.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { createMockProject } from '@/tests/mocks/project.mock.ts'
import { mockClientJsonContents } from '@/tests/fixtures/client-json.fixture.ts'
import { toStubBundle } from '@/tests/mocks/read-only-bundle.mock.ts'

type RunResult = {
  exitCode: number | undefined
  logs: string[]
  /** The `check` that the command gave to the sync step, one for each call. */
  checks: (boolean | undefined)[]
  /** The text of the config file after the command. */
  config: string
  /** `$schema` as the open `ClientJson` has it after the command. */
  schemaRef: string | undefined
  bundleDisposed: boolean
}

type RunArgs = {
  sync: ConfigSchemaSync
  checkFlag?: boolean
  jsonFlag?: boolean
}

const configText = '{\n  "source": "openapi.json",\n  "settings": {}\n}\n'

/** Runs the command on a project in a temporary folder, with the sync step replaced. */
const run = async ({ sync, checkFlag, jsonFlag }: RunArgs): Promise<RunResult> => {
  const projectPath = await Deno.makeTempDir()
  const configPath = join(projectPath, '.settings', 'skmtc.config.json')
  const schemaPath = join(projectPath, 'openapi.json')

  await Deno.mkdir(join(projectPath, '.settings'))
  await Deno.writeTextFile(configPath, configText)
  await Deno.writeTextFile(
    schemaPath,
    JSON.stringify({ openapi: '3.0.0', info: { title: 'T', version: '1' }, paths: {} })
  )

  const logs: string[] = []
  const originalLog = console.log
  console.log = (msg?: unknown) => logs.push(String(msg ?? ''))

  try {
    const manager = createMockManager()
    const project = createMockProject(manager, { name: 'my-api' })
    project.toPath = () => projectPath
    project.clientJson.contents = { settings: mockClientJsonContents.settings, source: schemaPath }
    const skmtcRoot = createMockSkmtcRoot(manager, { projects: [project] })
    const bundle = toStubBundle()
    const checks: (boolean | undefined)[] = []

    const { exitCode } = await withCapturedExit(async () => {
      await renderConfigSchema({
        projectName: 'my-api',
        checkFlag,
        jsonFlag,
        skmtcRoot,
        buildBundleFn: () => Promise.resolve(bundle),
        syncFn: args => {
          checks.push(args.check)
          return Promise.resolve(sync)
        }
      })
    })

    return {
      exitCode,
      logs,
      checks,
      config: await Deno.readTextFile(configPath),
      schemaRef: project.clientJson.schemaRef,
      bundleDisposed: bundle.disposed()
    }
  } finally {
    console.log = originalLog
    await Deno.remove(projectPath, { recursive: true })
  }
}

Deno.test('config-schema - a first schema points the config at it, in the file and in the open config', async () => {
  const result = await run({ sync: { type: 'created', path: '/p/.settings/config.schema.json' } })

  assertEquals(result.exitCode, 0)
  assertEquals(result.logs, ['Config schema written: /p/.settings/config.schema.json'])
  assertEquals(
    result.config,
    '{\n  "$schema": "./config.schema.json",\n  "source": "openapi.json",\n  "settings": {}\n}\n'
  )
  // The trap: the config was read before the key was there. Without this, a
  // write of the open config at cleanup puts the file back without the key.
  assertEquals(result.schemaRef, './config.schema.json')
  assertEquals(result.bundleDisposed, true)
})

Deno.test('config-schema - a schema that is up to date says so and leaves the config as it is', async () => {
  const result = await run({ sync: { type: 'current', path: '/p/.settings/config.schema.json' } })

  assertEquals(result.exitCode, 0)
  assertEquals(result.logs, ['Config schema is up to date: /p/.settings/config.schema.json'])
  assertEquals(result.config, configText)
  assertEquals(result.schemaRef, undefined)
})

Deno.test('config-schema --check - a schema that is out of date exits 1, for CI, and changes nothing', async () => {
  const result = await run({
    sync: { type: 'stale', path: '/p/.settings/config.schema.json' },
    checkFlag: true
  })

  assertEquals(result.exitCode, 1)
  assertEquals(result.checks, [true])
  assertEquals(result.logs, ['Config schema is out of date: /p/.settings/config.schema.json'])
  assertEquals(result.config, configText)
})

Deno.test('config-schema - a schema that cannot be made exits 1 and says why', async () => {
  const result = await run({ sync: { type: 'unavailable', reason: 'worker crashed' } })

  assertEquals(result.exitCode, 1)
  assertEquals(result.logs, ['Config schema not updated: worker crashed'])
  assertEquals(result.config, configText)
})

Deno.test('config-schema --json - one object with the project and what was done', async () => {
  const result = await run({
    sync: { type: 'updated', path: '/p/.settings/config.schema.json', causes: ['api'] },
    jsonFlag: true
  })

  assertEquals(result.exitCode, 0)
  assertEquals(result.logs.map(line => JSON.parse(line)), [
    {
      projectName: 'my-api',
      type: 'updated',
      path: '/p/.settings/config.schema.json',
      causes: ['api']
    }
  ])
})

Deno.test('config-schema - no project argument fails with a recipe (exit 2)', async () => {
  const { exitCode } = await withCapturedExit(async () => {
    await renderConfigSchema({ projectName: undefined })
  })

  assertEquals(exitCode, 2)
})
