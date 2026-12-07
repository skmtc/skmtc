import { assertEquals, assertRejects, assertStringIncludes, assertThrows } from '@std/assert'
import { join } from '@std/path/join'
import { ClientJson } from '@/lib/client-json.ts'
import { assertNoEjectedFiles } from '@/lib/config-ejected.ts'
import { Manager } from '@/lib/manager.ts'
import { ConfigValidationError } from '@/lib/parse-or-explain.ts'
import { toClientJsonContents } from '@/lib/to-client-json-contents.ts'
import { toProjectPath } from '@/lib/to-project-path.ts'
import { withConfigRoot } from '@/tests/config-files.mock.ts'

const ejectedConfig = { settings: { ejected: ['@/types/user.ts'] } }

Deno.test('assertNoEjectedFiles - a path in settings.ejected is an error that names the key', () => {
  const error = assertThrows(
    () => assertNoEjectedFiles(ejectedConfig, 'skmtc.config.json'),
    ConfigValidationError
  )

  assertStringIncludes(error.message, 'settings.ejected')
  assertStringIncludes(error.message, 'file ejection is removed')
})

Deno.test('assertNoEjectedFiles - a config with no path in settings.ejected passes', () => {
  assertEquals(
    [{}, { settings: {} }, { settings: { ejected: [] } }].map(config =>
      assertNoEjectedFiles(config, 'skmtc.config.json')
    ),
    [undefined, undefined, undefined]
  )
})

// The two readers that the commands use. `generate` and `clean` delete the
// files of an old manifest, so both must stop before a command runs.
Deno.test('a config with a path in settings.ejected stops both config readers', async () => {
  await withConfigRoot({ pets: { 'skmtc.config.json': ejectedConfig } }, async ({ settingsPath }) => {
    await assertRejects(
      () =>
        ClientJson.open({
          path: join(settingsPath('pets'), 'skmtc.config.json'),
          manager: new Manager()
        }),
      ConfigValidationError,
      'settings.ejected'
    )

    assertThrows(
      () => toClientJsonContents(toProjectPath('pets')),
      ConfigValidationError,
      'settings.ejected'
    )
  })
})
