import { assertEquals } from '@std/assert'
import { join } from '@std/path/join'
import {
  type ConfigSchemaSync,
  syncConfigSchemaAfterScaffold,
  syncProjectConfigSchema,
  toConfigSchemaLines
} from '@/lib/config-schema.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { createMockProject } from '@/tests/mocks/project.mock.ts'
import { mockClientJsonContents } from '@/tests/fixtures/client-json.fixture.ts'
import { toStubBundle } from '@/tests/mocks/read-only-bundle.mock.ts'

/**
 * These tests are the specification of the schema step of a command that
 * changes the stack (`install`, `clone`, `create`): when it runs, and that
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

Deno.test('after `create`: the step builds a bundle for the schema and deletes it', async () => {
  const { project, projectPath } = await toProject({ source: 'file' })
  const bundle = toStubBundle()

  const sync = await syncConfigSchemaAfterScaffold({
    project,
    buildBundleFn: () => Promise.resolve(bundle),
    syncFn: args => {
      assertEquals(args.bundlePath, bundle.bundlePath)
      return Promise.resolve(created(projectPath))
    }
  })

  assertEquals(sync, created(projectPath))
  assertEquals(bundle.disposed(), true)

  await Deno.remove(projectPath, { recursive: true })
})

Deno.test('after `create`: a stack that does not build yet gives a reason, and no build without an API document', async () => {
  const withDocument = await toProject({ source: 'file' })

  const refused = await syncConfigSchemaAfterScaffold({
    project: withDocument.project,
    buildBundleFn: () => Promise.reject(new Error('Module not found')),
    syncFn: () => Promise.resolve(created(withDocument.projectPath))
  })

  assertEquals(refused, {
    type: 'unavailable',
    reason: 'the stack does not build yet: Module not found'
  })

  const noDocument = await toProject({ source: undefined })
  const builds: string[] = []

  const skipped = await syncConfigSchemaAfterScaffold({
    project: noDocument.project,
    buildBundleFn: () => {
      builds.push('build')
      return Promise.reject(new Error('not reached'))
    }
  })

  assertEquals(skipped, undefined)
  assertEquals(builds, [])

  await Deno.remove(withDocument.projectPath, { recursive: true })
  await Deno.remove(noDocument.projectPath, { recursive: true })
})
