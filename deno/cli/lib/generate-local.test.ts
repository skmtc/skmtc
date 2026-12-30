import { assertEquals } from '@std/assert'
import { existsSync } from '@std/fs/exists'
import { join } from '@std/path/join'
import { stub } from '@std/testing/mock'
import type { ManifestContent } from '@skmtc/core/Manifest'
import type { ClientSettings } from '@skmtc/core/Settings'
import type { LogLine } from '@skmtc/core/LogLine'
import { GenerateArtifacts } from '@/lib/generate-artifacts.ts'
import { generateLocal } from '@/lib/generate-local.ts'
import type { GenerateResponse } from '@/types/generateResponse.ts'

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

/** Runs `generateLocal` against a worker result of `response`. */
const generateWith = async (
  projectPath: string,
  response: GenerateResponse,
  anchorsFlag?: boolean
) => {
  const workerStub = stub(GenerateArtifacts, 'generateWithWorker', () => Promise.resolve(response))

  try {
    return await generateLocal({
      bundlePath: 'bundle.js',
      schemaContents: '{}',
      fileType: 'json',
      clientSettings: undefined,
      manifestPath: join(projectPath, '.settings', 'manifest.json'),
      projectPath,
      schemaSource: undefined,
      anchorsFlag,
      // These tests are about the run. The schema of the config has its own.
      syncConfigSchemaFn: () => Promise.resolve({ type: 'unavailable', reason: 'not in this test' })
    })
  } finally {
    workerStub.restore()
  }
}

Deno.test('generateLocal - writes logs.ndjson beside manifest.json, and removes it without logs', async () => {
  const projectPath = Deno.makeTempDirSync()
  const logLinesPath = join(projectPath, '.settings', 'logs.ndjson')

  try {
    await generateWith(projectPath, { artifacts: {}, manifest, logs: [errorLine] })

    assertEquals(existsSync(join(projectPath, '.settings', 'manifest.json')), true)
    assertEquals(Deno.readTextFileSync(logLinesPath), `${JSON.stringify(errorLine)}\n`)

    // A bundle that pins an older core returns no `logs`.
    await generateWith(projectPath, { artifacts: {}, manifest })

    assertEquals(existsSync(logLinesPath), false)
  } finally {
    Deno.removeSync(projectPath, { recursive: true })
  }
})

// A stack server before 0.5.0 gives sidecars to every request, and the CLI
// asks a newer one for them. With anchors off, none of them is written.
Deno.test('generateLocal - sidecars in the response are written only when anchors are on', async () => {
  const response: GenerateResponse = { artifacts: {}, manifest, sidecars: {}, generationMap: [] }

  const offPath = await Deno.makeTempDir()
  const onPath = await Deno.makeTempDir()

  try {
    const off = await generateWith(offPath, response)
    const on = await generateWith(onPath, response, true)

    assertEquals(off.anchors, undefined)
    assertEquals(existsSync(join(offPath, '.maps')), false)
    assertEquals(on.anchors?.outDir, join(onPath, '.maps'))
  } finally {
    await Deno.remove(offPath, { recursive: true })
    await Deno.remove(onPath, { recursive: true })
  }
})

const unformatted = `export type A = {id: string}`
const formatted = `export type A = { id: string };\n`
const artifactPath = 'format-test/a.generated.ts'

/** The root that the CLI writes below, and what the run wrote for the one file. */
const generateFile = async (
  format: ClientSettings['format'],
  formatWarnings?: GenerateResponse['formatWarnings']
) => {
  const root = await Deno.realPath(await Deno.makeTempDir())
  const projectPath = join(root, '.skmtc', 'demo')
  Deno.mkdirSync(projectPath, { recursive: true })
  const previousCwd = Deno.cwd()
  Deno.chdir(root)

  const response: GenerateResponse = {
    formatWarnings,
    artifacts: { [artifactPath]: unformatted },
    manifest: {
      ...manifest,
      files: {
        [artifactPath]: {
          destinationPath: `@/a.generated.ts`,
          lines: 1,
          characters: unformatted.length
        }
      }
    }
  }
  const workerStub = stub(GenerateArtifacts, 'generateWithWorker', () => Promise.resolve(response))
  const manifestPath = join(projectPath, '.settings', 'manifest.json')

  try {
    await generateLocal({
      bundlePath: 'bundle.js',
      schemaContents: '{}',
      fileType: 'json',
      clientSettings: { basePath: 'format-test', format },
      manifestPath,
      projectPath,
      schemaSource: undefined
    })
    return {
      content: Deno.readTextFileSync(join(root, artifactPath)),
      characters: JSON.parse(Deno.readTextFileSync(manifestPath)).files[artifactPath].characters
    }
  } finally {
    workerStub.restore()
    Deno.chdir(previousCwd)
    Deno.removeSync(root, { recursive: true })
  }
}

Deno.test('generateLocal - settings.format writes formatted files, and the manifest has their size', async () => {
  const result = await generateFile([{ formatter: 'oxfmt' }])

  assertEquals(result, { content: formatted, characters: formatted.length })
})

Deno.test('generateLocal - settings.format gives the style, and only for the languages it lists', async () => {
  const noSemicolons = await generateFile([{ formatter: 'oxfmt', semi: false }])
  const other = await generateFile([{ formatter: 'gofmt' }])

  assertEquals(noSemicolons.content, 'export type A = { id: string }\n')
  assertEquals(other.content, unformatted)
})

Deno.test('generateLocal - without settings.format the files are as the generators wrote them', async () => {
  const result = await generateFile(undefined)

  assertEquals(result, { content: unformatted, characters: unformatted.length })
})

Deno.test('generateLocal - files that a stack server formatted keep the style of the stack', async () => {
  const result = await generateFile([{ formatter: 'oxfmt' }], [])

  assertEquals(result, { content: unformatted, characters: unformatted.length })
})

Deno.test('generateLocal - makes the schema of the config before the run, and points a first schema from the config', async () => {
  const projectPath = Deno.makeTempDirSync()
  const configPath = join(projectPath, '.settings', 'skmtc.config.json')
  const steps: string[] = []

  Deno.mkdirSync(join(projectPath, '.settings'))
  Deno.writeTextFileSync(configPath, '{\n  "settings": {}\n}\n')

  const workerStub = stub(GenerateArtifacts, 'generateWithWorker', () => {
    steps.push('run')
    return Promise.resolve({ artifacts: {}, manifest })
  })

  try {
    const result = await generateLocal({
      bundlePath: 'bundle.js',
      schemaContents: '{"openapi":"3.0.0"}',
      fileType: 'json',
      clientSettings: { basePath: 'src' },
      manifestPath: join(projectPath, '.settings', 'manifest.json'),
      projectPath,
      schemaSource: undefined,
      syncConfigSchemaFn: args => {
        steps.push(`schema ${args.bundlePath} ${args.schemaContents}`)
        return Promise.resolve({ type: 'created', path: 'config.schema.json' })
      }
    })

    // The schema first: it is then current even when the run fails.
    assertEquals(steps, ['schema bundle.js {"openapi":"3.0.0"}', 'run'])
    assertEquals(result.configSchema, { type: 'created', path: 'config.schema.json' })
    assertEquals(
      Deno.readTextFileSync(configPath),
      '{\n  "$schema": "./config.schema.json",\n  "settings": {}\n}\n'
    )
  } finally {
    workerStub.restore()
    Deno.removeSync(projectPath, { recursive: true })
  }
})

Deno.test('generateLocal - a run on a deployed stack has no bundle to describe, so it leaves the schema alone', async () => {
  const projectPath = Deno.makeTempDirSync()
  const calls: string[] = []
  const workerStub = stub(GenerateArtifacts, 'generateWithWorker', () =>
    Promise.resolve({ artifacts: {}, manifest })
  )

  try {
    const result = await generateLocal({
      bundlePath: undefined,
      stackUrl: 'https://stack.example',
      schemaContents: '{}',
      fileType: 'json',
      clientSettings: undefined,
      manifestPath: join(projectPath, '.settings', 'manifest.json'),
      projectPath,
      schemaSource: undefined,
      syncConfigSchemaFn: () => {
        calls.push('schema')
        return Promise.resolve({ type: 'current', path: 'config.schema.json' })
      }
    })

    assertEquals(calls, [])
    assertEquals(result.configSchema, undefined)
  } finally {
    workerStub.restore()
    Deno.removeSync(projectPath, { recursive: true })
  }
})

Deno.test('generateLocal - a run on a document that the config does not name leaves the schema alone', async () => {
  const projectPath = Deno.makeTempDirSync()
  const calls: string[] = []
  const workerStub = stub(GenerateArtifacts, 'generateWithWorker', () =>
    Promise.resolve({ artifacts: {}, manifest })
  )

  try {
    // The trap: `generate <project> <another-schema>` would replace the
    // committed schema with one for that other API.
    const result = await generateLocal({
      bundlePath: 'bundle.js',
      isConfigDocument: false,
      schemaContents: '{}',
      fileType: 'json',
      clientSettings: undefined,
      manifestPath: join(projectPath, '.settings', 'manifest.json'),
      projectPath,
      schemaSource: 'another.json',
      syncConfigSchemaFn: () => {
        calls.push('schema')
        return Promise.resolve({ type: 'current', path: 'config.schema.json' })
      }
    })

    assertEquals(calls, [])
    assertEquals(result.configSchema, undefined)
  } finally {
    workerStub.restore()
    Deno.removeSync(projectPath, { recursive: true })
  }
})
