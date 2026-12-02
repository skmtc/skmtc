import { assertEquals, assertStringIncludes } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import { parse as parseYaml } from '@std/yaml/parse'
import { shouldSkipRegistryCheck } from '@/lib/registry-check.ts'
import { withConfigRoot } from '@/tests/config-files.mock.ts'

// These tests run the CLI as a process: the exit code and the two streams
// are what a CI step and an agent read, and no unit test sees them.

const cliDir = fromFileUrl(new URL('..', import.meta.url))

// The fixtures of `@skmtc/openapi-overlays`, which are those of the tests of
// openapi-overlays-js.
const fixtures = fromFileUrl(new URL('../../openapi-overlays/fixtures', import.meta.url))

type Run = { code: number; stdout: string; stderr: string }

const runOverlay = async (args: string[], cwd = fixtures): Promise<Run> => {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ['run', '--allow-all', '--config', join(cliDir, 'deno.json'), join(cliDir, 'mod.ts'), 'overlay', ...args],
    cwd,
    stdin: 'null',
    stdout: 'piped',
    stderr: 'piped',
    env: { NO_COLOR: '1' }
  }).output()

  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

  return { code, stdout: decode(stdout), stderr: decode(stderr) }
}

const expected = async (name: string): Promise<unknown> =>
  parseYaml(await Deno.readTextFile(join(fixtures, 'expected', `${name}.yaml`)))

Deno.test('skmtc overlay prints the document after the overlay, in the format of the document', async () => {
  const { code, stdout, stderr } = await runOverlay([
    'openapi/openapi-with-servers.yaml',
    '--overlay',
    'overlays/remove-server.yaml'
  ])

  assertEquals(code, 0)
  assertEquals(stderr, '')
  // YAML, as the document is.
  assertStringIncludes(stdout, 'openapi: 3.1.0\n')
  assertEquals(parseYaml(stdout), await expected('one-less-server'))
})

Deno.test('skmtc overlay takes --openapi and --overlay as openapi-overlays-js does', async () => {
  const { code, stdout } = await runOverlay([
    '--openapi',
    'openapi/town.yaml',
    '--overlay',
    'overlays/building-description.yaml',
    '--format',
    'json'
  ])

  assertEquals(code, 0)
  assertEquals(JSON.parse(stdout), await expected('town-building-description'))
  // With lines, as `JSON.stringify(document, null, 2)` writes it.
  assertStringIncludes(stdout, '{\n  "openapi": "3.1.0",\n')
})

Deno.test('skmtc overlay applies more than one --overlay in order, and writes to --output', async () => {
  const output = await Deno.makeTempFile({ suffix: '.json' })

  const { code, stdout } = await runOverlay([
    'openapi/town.yaml',
    '--overlay',
    'overlays/building-description.yaml',
    '--overlay',
    'overlays/remove-descriptions.yaml',
    '--format',
    'json',
    '--output',
    output
  ])

  assertEquals(code, 0)
  assertEquals(stdout, '')
  // The second overlay removes the description that the first one added.
  assertEquals((await Deno.readTextFile(output)).includes('"description"'), false)

  await Deno.remove(output)
})

Deno.test('skmtc overlay goes on after an action that fails, and --strict exits 1 with no document', async () => {
  const args = ['openapi/immutable.yaml', '--overlay', 'overlays/immutable.yaml']
  const message = 'Error applying overlay overlays/immutable.yaml: '

  const loose = await runOverlay(args)

  assertEquals(loose.code, 0)
  assertStringIncludes(loose.stderr, message)
  assertEquals(parseYaml(loose.stdout), await expected('immutable'))

  const strict = await runOverlay([...args, '--strict'])

  assertEquals(strict.code, 1)
  assertStringIncludes(strict.stderr, message)
  assertEquals(strict.stdout, '')

  const quiet = await runOverlay([...args, '--quiet'])

  assertEquals(quiet.stderr, '')

  // With --json too, a strict run that failed has no document.
  const strictJson = await runOverlay([...args, '--strict', '--json'])
  const result = JSON.parse(strictJson.stdout)

  assertEquals(strictJson.code, 1)
  assertEquals([result.failed, result.document], [true, null])
})

Deno.test('skmtc overlay --json prints the report of each overlay and the document', async () => {
  const { code, stdout } = await runOverlay([
    'openapi/town.yaml',
    '--overlay',
    'overlays/remove-example.yaml',
    '--json'
  ])

  const result = JSON.parse(stdout)

  assertEquals(code, 0)
  assertEquals(result.failed, false)
  assertEquals(result.overlays, [
    {
      source: 'overlays/remove-example.yaml',
      error: null,
      actions: [
        {
          target: "$.components.schemas.Building.properties['building'].example",
          matches: 1,
          error: null
        }
      ]
    }
  ])
  assertEquals(result.document, await expected('town-remove-example'))
})

Deno.test('skmtc overlay keeps a date of a YAML document, and refuses JSON that it cannot read', async () => {
  const dir = await Deno.makeTempDir()

  await Deno.writeTextFile(join(dir, 'dated.yaml'), 'openapi: 3.1.0\nx-date: 2017-07-21\nx-max: .inf\n')
  await Deno.writeTextFile(join(dir, 'half.json'), '{"openapi":"3.1.0","x-half":"\\ud83d"}')

  const overlay = join(fixtures, 'overlays/empty.yaml')

  const yaml = await runOverlay(['dated.yaml', '--overlay', overlay], dir)
  const json = await runOverlay(['dated.yaml', '--overlay', overlay, '--format', 'json'], dir)

  // A date again when the YAML is read, not a string.
  assertEquals(parseYaml(yaml.stdout), {
    openapi: '3.1.0',
    'x-date': new Date('2017-07-21'),
    'x-max': Infinity
  })
  assertEquals(JSON.parse(json.stdout), {
    openapi: '3.1.0',
    'x-date': '2017-07-21T00:00:00.000Z',
    'x-max': null
  })

  // Not read as YAML, which would change the string.
  const half = await runOverlay(['half.json', '--overlay', overlay], dir)

  assertEquals(half.code, 2)
  assertStringIncludes(half.stderr, 'half of a surrogate pair')
  assertEquals(half.stdout, '')

  await Deno.remove(dir, { recursive: true })
})

Deno.test('skmtc overlay runs with no answer from the registry', () => {
  // Exit 1 for a registry that does not answer would read as a failed
  // overlay in CI, and the module that applies overlays is in the binary.
  assertEquals(shouldSkipRegistryCheck(['overlay', 'openapi.yaml', '--overlay', 'fixes.yaml']), true)
})

Deno.test('skmtc overlay exits 2 when it does not run', async () => {
  const noDocument = await runOverlay([])
  const noOverlay = await runOverlay(['openapi/town.yaml'])
  const twice = await runOverlay(['openapi/town.yaml', '--openapi', 'openapi/town.yaml', '--overlay', 'overlays/empty.yaml'])
  const format = await runOverlay(['openapi/town.yaml', '--overlay', 'overlays/empty.yaml', '--format', 'xml'])
  const missing = await runOverlay(['openapi/town.yaml', '--overlay', 'overlays/there-is-none.yaml'])
  const noSuchDocument = await runOverlay(['openapi/there-is-none.yaml', '--overlay', 'overlays/empty.yaml'])
  // Exit 1 is only for --strict: a result that cannot be written is exit 2.
  const noSuchFolder = await runOverlay([
    'openapi/town.yaml',
    '--overlay',
    'overlays/empty.yaml',
    '--output',
    join(fixtures, 'there-is-no-such-folder', 'out.yaml')
  ])

  assertEquals(
    [noDocument, noOverlay, twice, format, missing, noSuchDocument, noSuchFolder].map(({ code }) => code),
    [2, 2, 2, 2, 2, 2, 2]
  )
  assertStringIncludes(noDocument.stderr, 'skmtc overlay [document] --overlay <overlay>')
  assertStringIncludes(format.stderr, '--format must be one of yaml, json')
  assertStringIncludes(missing.stderr, 'could not read the overlay overlays/there-is-none.yaml')
  assertEquals(missing.stdout, '')
})

Deno.test('skmtc overlay --project prints the schema that generate reads', async () => {
  const config = {
    'skmtc.config.json': {
      source: 'openapi.json',
      overlays: ['overlays/title.json'],
      settings: { basePath: 'src' }
    }
  }

  const projects = {
    pets: config,
    plain: { 'skmtc.config.json': { source: 'openapi.json', settings: { basePath: 'src' } } },
    old: { 'client.json': { source: 'openapi.json', settings: { basePath: 'src', system: {} } } }
  }

  await withConfigRoot(projects, async ({ tempRoot }) => {
    await Deno.writeTextFile(
      join(tempRoot, 'openapi.json'),
      JSON.stringify({ openapi: '3.1.0', info: { title: 'pets', version: '1' }, paths: {} })
    )
    await Deno.mkdir(join(tempRoot, 'overlays'))
    await Deno.writeTextFile(
      join(tempRoot, 'overlays', 'title.json'),
      JSON.stringify({ overlay: '1.0.0', actions: [{ target: '$.info', update: { title: 'cats' } }] })
    )

    const { code, stdout } = await runOverlay(['--project', 'pets'], tempRoot)

    assertEquals(code, 0)
    assertEquals(JSON.parse(stdout).info.title, 'cats')

    // Another project of the workspace has a deprecated config name. With
    // --quiet that is not this command's to report, and --json has only the
    // keys of its documented result.
    const quiet = await runOverlay(['--project', 'pets', '--quiet'], tempRoot)
    const json = await runOverlay(['--project', 'pets', '--json'], tempRoot)

    assertEquals([quiet.code, quiet.stderr], [0, ''])
    assertEquals(Object.keys(JSON.parse(json.stdout)), ['failed', 'overlays', 'document'])

    const noOverlays = await runOverlay(['--project', 'plain'], tempRoot)

    assertEquals(noOverlays.code, 2)
    assertStringIncludes(noOverlays.stderr, 'project "plain" lists no overlays in its config')

    // Only a folder directly under the root is a project: a path that leaves
    // the workspace reads no config.
    const outside = await runOverlay(['--project', '../pets'], tempRoot)

    assertEquals(outside.code, 2)
    assertStringIncludes(outside.stderr, 'there is no project "../pets"')
  })
})
