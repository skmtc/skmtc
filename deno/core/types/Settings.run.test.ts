import { assertEquals } from '@std/assert'
import { type ClientSettings, toRunSettings } from '@/types/Settings.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('the settings of a run with no settings have each default', () => {
  assertEquals(toRunSettings(undefined), {
    basePath: '',
    packages: [],
    enrichments: {},
    include: [],
    skip: [],
    generatedSuffix: '.generated',
    generate: { deduplicate: 'increment', fileCase: 'merge' }
  })
  assertEquals(toRunSettings({}), fillers.RunSettings)
})

Deno.test('the settings of a run keep each setting that the host gives', () => {
  const settings = {
    basePath: './src',
    packages: [{ rootPath: 'packages/sdk', moduleName: '@acme/sdk' }],
    skip: ['gen-a'],
    generatedSuffix: '',
    generate: { fileCase: 'strict' },
    parse: { allOf: 'latestWins' }
  } satisfies ClientSettings

  assertEquals(toRunSettings(settings), {
    ...settings,
    enrichments: {},
    include: [],
    skip: ['gen-a'],
    generate: { deduplicate: 'increment', fileCase: 'strict' }
  })
})
