/**
 * End to end: top-level groups load only when called (spec R42). Needs to
 * spawn `deno`: `deno task test:e2e`.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { join } from '@std/path'
import { assertNoResultErrors, toDocumentObject } from '../support.ts'
import { run } from '../run.ts'
import { writeProject } from './project.ts'

const ok = { '200': { description: 'OK' } }

const document = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Lazy', version: '1' },
  servers: [{ url: 'http://127.0.0.1:1' }],
  paths: {
    '/alpha/items': { get: { summary: 'List alpha items', responses: ok } },
    '/beta/items': { get: { summary: 'List beta items', responses: ok } },
  },
  'x-forge-group-info': {},
}, 'lazy document')

const generated = run({ document })
const { project, deno, cli } = await writeProject(generated.artifacts, 'gen-cli-lazy-')

// The trap: a header import of a group loads its whole subtree at startup.
// With beta's files gone, anything that loads beta fails; what does not
// load it still works.
await Deno.remove(join(project, 'src/cli/beta'), { recursive: true })

Deno.test('the lazy CLI generates without errors', () => {
  assertNoResultErrors(generated.manifest)
})

Deno.test('--help lists every top-level group and loads none of them', async () => {
  const help = await cli(['--help'])

  assertEquals(help.stderr, '')
  assertEquals(help.code, 0)
  assertStringIncludes(help.stdout, 'alpha')
  assertStringIncludes(help.stdout, 'beta')
})

Deno.test('calling one group loads only that group', async () => {
  const alpha = await cli(['alpha', '--help'])

  assertEquals(alpha.stderr, '')
  assertEquals(alpha.code, 0)
  assertStringIncludes(alpha.stdout, 'Usage: lazy alpha')

  // `help <group>` loads the group it names.
  const helpAlpha = await cli(['help', 'alpha'])

  assertEquals(helpAlpha.code, 0)
  assertStringIncludes(helpAlpha.stdout, 'Usage: lazy alpha')

  // Calling beta loads beta, whose files are gone.
  const beta = await cli(['beta', '--help'])

  assertEquals(beta.code === 0, false)
})

Deno.test('a global option value equal to a group name does not load that group', async () => {
  const listed = await cli(['--base-url', 'beta', 'alpha', '--help'])

  assertEquals(listed.stderr, '')
  assertEquals(listed.code, 0)
  assertStringIncludes(listed.stdout, 'Usage: lazy alpha')
})

Deno.test('deno check still covers a group that loads on demand', async () => {
  // The trap: if the check stopped at the dynamic import, a type error in a
  // group would surface only when a user called it. Run last: it breaks alpha.
  const command = Object.keys(generated.artifacts).find((path) =>
    path.startsWith('src/cli/alpha/') && !path.endsWith('index.generated.ts')
  )

  if (command === undefined) {
    throw new Error('no command file under src/cli/alpha')
  }

  const file = join(project, command)
  await Deno.writeTextFile(file, `${await Deno.readTextFile(file)}\nexport const broken: number = 'not a number'\n`)

  const check = await deno(['check', '--quiet', 'bin.ts'])

  assertEquals(check.code === 0, false)
  assertStringIncludes(check.stderr, command.replace('src/', ''))
})
