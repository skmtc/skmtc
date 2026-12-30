import { assertEquals } from '@std/assert'
import { join } from '@std/path/join'
import {
  type ConfigSchemaSync,
  syncProjectConfigSchema,
  toConfigSchemaLines
} from '@/lib/config-schema.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { createMockProject } from '@/tests/mocks/project.mock.ts'
import { mockClientJsonContents } from '@/tests/fixtures/client-json.fixture.ts'
import { SchemaFile } from '@/lib/schema-file.ts'

/**
 * These tests are the specification of the schema step of a command that
 * changes the stack (`install`, `clone`): when it runs, and that
 * it never fails the command.
 */

const configText = '{\n  "source": "openapi.json",\n  "settings": {}\n}\n'

const documentText = JSON.stringify({
  openapi: '3.0.0',
  info: { title: 'T', version: '1' },
  paths: {}
})

type ProjectArgs = {
  /** `undefined` for a config that names no API document. */
  source: 'file' | 'missing-file' | undefined
}

/** A project in a temporary folder, with a config file and an API document. */
const toProject = async ({ source }: ProjectArgs) => {
  const projectPath = await Deno.makeTempDir()
  const documentPath = join(projectPath, 'openapi.json')

  await Deno.mkdir(join(projectPath, '.settings'))
  await Deno.writeTextFile(join(projectPath, '.settings', 'skmtc.config.json'), configText)

  if (source === 'file') {
    await Deno.writeTextFile(documentPath, documentText)
  }

  const project = createMockProject(createMockManager(), { name: 'my-api' })
  project.toPath = () => projectPath
  // No document read yet: the step then reads the `source` itself.
  project.schemaFile = SchemaFile.create()
  project.clientJson.contents = {
    settings: mockClientJsonContents.settings,
    ...(source === undefined ? {} : { source: documentPath })
  }

  return { project, projectPath }
}

const readConfig = (projectPath: string) =>
  Deno.readTextFile(join(projectPath, '.settings', 'skmtc.config.json'))

const created = (projectPath: string): ConfigSchemaSync => ({
  type: 'created',
  path: join(projectPath, '.settings', 'config.schema.json')
})

Deno.test('a new schema file after an install: the config gets `$schema`', async () => {
  const { project, projectPath } = await toProject({ source: 'file' })
  const bundlePaths: string[] = []

  const sync = await syncProjectConfigSchema({
    project,
    bundlePath: 'file:///bundle.js',
    syncFn: args => {
      bundlePaths.push(args.bundlePath)
      assertEquals(args.schemaContents, documentText)
      return Promise.resolve(created(projectPath))
    }
  })

  assertEquals(sync, created(projectPath))
  assertEquals(bundlePaths, ['file:///bundle.js'])
  assertEquals(JSON.parse(await readConfig(projectPath)).$schema, './config.schema.json')

  await Deno.remove(projectPath, { recursive: true })
})

Deno.test('a config that names no API document: no schema step, and nothing to say', async () => {
  const { project, projectPath } = await toProject({ source: undefined })
  const calls: string[] = []

  const sync = await syncProjectConfigSchema({
    project,
    bundlePath: 'file:///bundle.js',
    syncFn: () => {
      calls.push('sync')
      return Promise.resolve(created(projectPath))
    }
  })

  assertEquals(sync, undefined)
  assertEquals(calls, [])
  assertEquals(toConfigSchemaLines(sync), [])
  assertEquals(await readConfig(projectPath), configText)

  await Deno.remove(projectPath, { recursive: true })
})

Deno.test('an API document that cannot be read gives a reason, and does not fail the command', async () => {
  const { project, projectPath } = await toProject({ source: 'missing-file' })

  const sync = await syncProjectConfigSchema({
    project,
    bundlePath: 'file:///bundle.js',
    syncFn: () => Promise.resolve(created(projectPath))
  })

  assertEquals(sync?.type, 'unavailable')
  assertEquals(
    toConfigSchemaLines(sync)[0]?.startsWith(
      'Config schema not updated: the API document could not be read: '
    ),
    true
  )
  assertEquals(await readConfig(projectPath), configText)

  await Deno.remove(projectPath, { recursive: true })
})

Deno.test('a schema that is up to date gives no line', () => {
  assertEquals(toConfigSchemaLines({ type: 'current', path: '/p/config.schema.json' }), [])
  assertEquals(toConfigSchemaLines({ type: 'updated', path: '/p/config.schema.json' }), [
    'Config schema updated: /p/config.schema.json'
  ])
})

Deno.test('a project on a deployed stack (`serverUrl`) keeps its schema as it is, as in a run', async () => {
  const { project, projectPath } = await toProject({ source: 'file' })
  const calls: string[] = []

  project.clientJson.contents = {
    ...project.clientJson.contents,
    settings: mockClientJsonContents.settings,
    serverUrl: 'https://stack.example/x'
  }

  const sync = await syncProjectConfigSchema({
    project,
    bundlePath: 'file:///bundle.js',
    syncFn: () => {
      calls.push('sync')
      return Promise.resolve(created(projectPath))
    }
  })

  assertEquals(sync, undefined)
  assertEquals(calls, [])
  assertEquals(await readConfig(projectPath), configText)

  await Deno.remove(projectPath, { recursive: true })
})

Deno.test('the step uses the document that the project read when it opened, and reads no second time', async () => {
  const { project, projectPath } = await toProject({ source: 'file' })
  const documentPath = join(projectPath, 'openapi.json')
  const documents: string[] = []

  // The project reads the document, and the file then goes away: a second
  // read would give `unavailable`.
  project.schemaFile = await SchemaFile.openFromSource(documentPath)
  await Deno.remove(documentPath)

  const sync = await syncProjectConfigSchema({
    project,
    bundlePath: 'file:///bundle.js',
    syncFn: args => {
      documents.push(args.schemaContents)
      return Promise.resolve({ type: 'current', path: '/p/config.schema.json' })
    }
  })

  assertEquals(sync?.type, 'current')
  assertEquals(documents, [documentText])

  await Deno.remove(projectPath, { recursive: true })
})
