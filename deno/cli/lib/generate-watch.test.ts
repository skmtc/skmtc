import { assertEquals } from '@std/assert/equals'
import { join } from '@std/path/join'
import {
  shouldIgnore,
  toAnchorsPath,
  toShouldIgnore,
  toWatchPaths
} from '@/lib/generate-watch.ts'
import { toStackConfigName } from '@/lib/stack-config-name.ts'
import { toProjectPath } from '@/lib/to-project-path.ts'
import { withConfigRoot } from '@/tests/config-files.mock.ts'

Deno.test('shouldIgnore - the config that install reads a planned stack with starts no build', () => {
  assertEquals(shouldIgnore(`/app/.skmtc/api/${toStackConfigName()}`), true)
  assertEquals(shouldIgnore('/app/.skmtc/api/deno.json'), false)
})

// A run writes the bundle, the worker and `.settings`: a change there that
// started a run would start the next one, with no end.
Deno.test('shouldIgnore - what a run itself writes starts no run', () => {
  assertEquals(shouldIgnore('/app/.skmtc/api/bundle.js'), true)
  assertEquals(shouldIgnore('/app/.skmtc/api/worker.ts'), true)
  assertEquals(shouldIgnore('/app/.skmtc/api/.settings/manifest.json'), true)
  assertEquals(shouldIgnore('/app/.skmtc/api/deno.lock'), true)
  assertEquals(shouldIgnore('/app/.skmtc/api/deno.json'), false)
  assertEquals(shouldIgnore('/app/.skmtc/api/gen-zod/src/mod.ts'), false)
})

// The risk: on Windows the watcher gives paths with `\`. The checks read
// `/`, so no path was ignored there, and each run started the next one.
Deno.test('shouldIgnore and toShouldIgnore - a Windows path is ignored as its POSIX form is', () => {
  const project = 'C:\\app\\.skmtc\\api'

  assertEquals(shouldIgnore(`${project}\\.settings\\manifest.json`), true)
  assertEquals(shouldIgnore(`${project}\\bundle.js`), true)
  assertEquals(shouldIgnore(`${project}\\${toStackConfigName()}`), true)
  assertEquals(shouldIgnore(`${project}\\gen-zod\\src\\mod.ts`), false)

  const ignores = toShouldIgnore(`${project}\\.maps`)

  assertEquals(ignores(`${project}\\.maps`), true)
  assertEquals(ignores(`${project}\\.maps\\src\\pet.ts.map.json`), true)
  assertEquals(ignores(`${project}\\.mapsets\\mod.ts`), false)
})

// With anchors on, each run deletes the sidecar folder and writes it again.
// It is in the project folder, so a run would start the next one, with no end.
Deno.test('toShouldIgnore - the anchors folder of the project starts no run', async () => {
  const anchors = (out?: string) => ({
    'skmtc.config.json': { settings: { basePath: 'src', anchors: { enabled: true, out } } }
  })

  await withConfigRoot({ pets: anchors(), shop: anchors('maps/anchors') }, () => {
    const pets = toProjectPath('pets')
    const shop = toProjectPath('shop')

    assertEquals(toAnchorsPath('pets'), join(pets, '.maps'))
    assertEquals(toAnchorsPath('shop'), join(shop, 'maps/anchors'))

    const ignoresPets = toShouldIgnore(toAnchorsPath('pets'))

    assertEquals(ignoresPets(join(pets, '.maps')), true)
    assertEquals(ignoresPets(join(pets, '.maps', 'src', 'pet.ts.map.json')), true)
    assertEquals(ignoresPets(join(pets, '.mapsets', 'mod.ts')), false)
    assertEquals(ignoresPets(join(pets, 'gen-zod', 'src', 'mod.ts')), false)
    assertEquals(ignoresPets(join(pets, 'bundle.js')), true)

    assertEquals(toShouldIgnore(toAnchorsPath('shop'))(join(shop, 'maps/anchors/a.json')), true)
  })
})

const config = (overlays?: string[]) => ({
  'skmtc.config.json': { source: 'openapi.yaml', overlays, settings: { basePath: 'src' } }
})

Deno.test('toWatchPaths - the project folder, the schema file and the overlay files of the config', async () => {
  await withConfigRoot({ pets: config(['fixes.yaml', 'https://example.com/names.yaml']) }, () => {
    const root = Deno.cwd()

    assertEquals(toWatchPaths({ projectName: 'pets', schemaSource: 'openapi.yaml', overlays: undefined }), [
      toProjectPath('pets'),
      join(root, 'openapi.yaml'),
      join(root, 'fixes.yaml')
    ])
  })
})

Deno.test('toWatchPaths - a schema from a URL is not watched, and --overlay takes the place of the config list', async () => {
  await withConfigRoot({ pets: config(['fixes.yaml']) }, () => {
    const root = Deno.cwd()

    assertEquals(
      toWatchPaths({
        projectName: 'pets',
        schemaSource: 'https://example.com/openapi.yaml',
        overlays: ['flag.yaml']
      }),
      [toProjectPath('pets'), join(root, 'flag.yaml')]
    )
  })
})
