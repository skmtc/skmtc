/**
 * End to end: the models with awkward refNames (test/namingFixtures.ts)
 * type-check and load. Needs to spawn `deno`: `deno task test:e2e`.
 */
import { assertEquals } from '@std/assert'
import { namingDocument } from '../namingFixtures.ts'
import { run } from '../run.ts'
import { assertNoResultErrors } from '../support.ts'
import { writeProject } from './project.ts'

const generated = run({ document: namingDocument })
const { deno, cli } = await writeProject(generated.artifacts, 'gen-cli-naming-')

Deno.test('the CLI of awkward refNames type-checks', async () => {
  assertNoResultErrors(generated.manifest)

  // The trap: upstream gen-typescript wrote `export type 2fa`, and a file
  // name with `<` or `:` cannot be written on Windows.
  const check = await deno(['check', '--quiet', 'bin.ts'])

  assertEquals(check.stderr, '')
  assertEquals(check.code, 0)
})

Deno.test('the CLI of awkward refNames starts', async () => {
  const help = await cli(['--help'])

  assertEquals(help.stderr, '')
  assertEquals(help.code, 0)
})
