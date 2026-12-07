import { assertEquals } from '@std/assert/equals'
import { join } from '@std/path/join'
import { shouldIgnore, toWatchPaths } from '@/lib/generate-watch.ts'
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
  assertEquals(shouldIgnore('/app/.skmtc/api/gen-zod/src/mod.ts'), false)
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
