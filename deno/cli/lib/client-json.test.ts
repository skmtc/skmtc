import { assertEquals } from '@std/assert/equals'
import { ClientJson } from '@/lib/client-json.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { join } from '@std/path/join'
import { ensureDir } from '@std/fs/ensure-dir'

Deno.test('ClientJson - create returns instance with default settings', () => {
  const path = '/test/path/client.json'
  const clientJson = ClientJson.create({ path, basePath: 'src' })

  assertEquals(clientJson.contents?.settings.basePath, 'src')
  assertEquals(clientJson.path, path)
})

Deno.test('ClientJson - toPath returns correct path', () => {
  const projectPath = '/test/project'
  const path = ClientJson.toPath({ projectPath })

  assertEquals(path.includes('.settings'), true)
  assertEquals(path.endsWith('skmtc.config.json'), true)
})

Deno.test('ClientJson - updateContents merges settings', () => {
  const clientJson = ClientJson.create({ path: '/test', basePath: 'src' })

  clientJson.updateContents({ settings: { basePath: 'lib' } })

  assertEquals(clientJson.contents?.settings.basePath, 'lib')
})

Deno.test('ClientJson - open returns null contents when file does not exist', async () => {
  const manager = createMockManager()
  const clientJson = await ClientJson.open({
    path: '/non-existent/client.json',
    manager
  })

  assertEquals(clientJson.contents, null)
})

Deno.test('ClientJson - write and open cycle works', async () => {
  const tempDir = await Deno.makeTempDir()
  const clientPath = join(tempDir, '.settings', 'client.json')

  try {
    await ensureDir(join(tempDir, '.settings'))

    const clientJson = ClientJson.create({ path: clientPath, basePath: 'src' })
    await clientJson.write()

    const manager = createMockManager()
    const loaded = await ClientJson.open({ path: clientPath, manager })

    assertEquals(loaded.contents?.settings.basePath, 'src')
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test('ClientJson - a write keeps `$schema`, first in the file', async () => {
  const tempDir = await Deno.makeTempDir()
  const configPath = join(tempDir, '.settings', 'skmtc.config.json')

  try {
    await ensureDir(join(tempDir, '.settings'))
    await Deno.writeTextFile(
      configPath,
      JSON.stringify({ $schema: './config.schema.json', source: 'a.json', settings: {} })
    )

    const loaded = await ClientJson.open({ path: configPath, manager: createMockManager() })

    // The trap: the settings schema of core drops the key, so `contents` does
    // not have it. Without `schemaRef`, a write removes it from the file.
    assertEquals(loaded.contents && '$schema' in loaded.contents, false)

    loaded.updateContents({ source: 'b.json' })
    await loaded.write()

    const written = JSON.parse(await Deno.readTextFile(configPath))

    assertEquals(Object.keys(written)[0], '$schema')
    assertEquals(written.$schema, './config.schema.json')
    assertEquals(written.source, 'b.json')
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})
