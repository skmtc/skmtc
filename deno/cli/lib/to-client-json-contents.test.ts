import { assertEquals, assertThrows } from '@std/assert'
import { join } from '@std/path/join'
import { ConfigValidationError } from '@/lib/parse-or-explain.ts'
import { toClientJsonContents } from '@/lib/to-client-json-contents.ts'
import { toProjectPath } from '@/lib/to-project-path.ts'
import { withConfigRoot } from '@/tests/config-files.mock.ts'

// Without the error, `generate` leaves out every setting, `basePath` too, and
// writes the files to another folder.
Deno.test('toClientJsonContents - a config with a wrong setting is an error that names it', async () => {
  const config = {
    settings: { basePath: 'src', format: [{ formatter: 'oxfmt', singleQuotes: true }] }
  }

  await withConfigRoot({ pets: { 'skmtc.config.json': config } }, () => {
    assertThrows(
      () => toClientJsonContents(toProjectPath('pets')),
      ConfigValidationError,
      'settings.format.0.singleQuotes'
    )
    return Promise.resolve()
  })
})

Deno.test('toClientJsonContents - a project with no config has no contents', async () => {
  await withConfigRoot({ pets: {} }, () => {
    assertEquals(toClientJsonContents(toProjectPath('pets')), undefined)
    return Promise.resolve()
  })
})

Deno.test('toClientJsonContents - a config that is not JSON is an error that names the file', async () => {
  await withConfigRoot({ pets: { 'skmtc.config.json': {} } }, ({ settingsPath }) => {
    Deno.writeTextFileSync(join(settingsPath('pets'), 'skmtc.config.json'), '{"settings":{"basePath":"src",}}')

    assertThrows(
      () => toClientJsonContents(toProjectPath('pets')),
      Error,
      'not valid JSON'
    )
    return Promise.resolve()
  })
})
