import { assertEquals, assertStringIncludes } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import { parse as parseYaml } from '@std/yaml/parse'
import { type RenderOverlayArgs, renderOverlay } from '@/commands/overlay.ts'
import { shouldSkipRegistryCheck } from '@/lib/registry-check.ts'
import { withConfigRoot } from '@/tests/config-files.mock.ts'
import { withCapturedExit } from '@/tests/strict-mode-helpers.test.ts'

// The exit code and the two streams are what a CI step and an agent read.
// `runOverlay` runs the CLI as a process: for the streams of a real run, the
// arguments as the CLI reads them, and a project found from the folder.
// `overlay` runs the command in this process, with the same exit code and
// streams, and no CLI to start: about 0.7 s less for each run.

const cliDir = fromFileUrl(new URL('..', import.meta.url))

// The fixtures of `@skmtc/openapi-overlays`, which are those of the tests of
// openapi-overlays-js.
const fixtures = fromFileUrl(new URL('../../openapi-overlays/fixtures', import.meta.url))

// An Overlay of the CLI's own tests: it changes nothing, and has no warning.
const noChange = fromFileUrl(new URL('../overlays/fixtures/no-change.yaml', import.meta.url))
// An Overlay 1.0 with one action, which fails.
const updateString = fromFileUrl(new URL('../overlays/fixtures/update-string.yaml', import.meta.url))

type Run = { code: number; stdout: string; stderr: string }

const runOverlay = async (args: string[], cwd = fixtures): Promise<Run> => {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ['run', '--quiet', '--allow-all', '--config', join(cliDir, 'deno.json'), join(cliDir, 'mod.ts'), 'overlay', ...args],
    cwd,
    stdin: 'null',
    stdout: 'piped',
    stderr: 'piped',
    env: { NO_COLOR: '1' }
  }).output()

  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

  return { code, stdout: decode(stdout), stderr: decode(stderr) }
}

/** A path of the fixtures, absolute: a run in this process has no folder of its own. */
const fixture = (path: string): string => join(fixtures, path)

const overlay = async (args: RenderOverlayArgs): Promise<Run> => {
  const written: string[] = []
  const write = (text: string): Promise<void> => {
    written.push(text)

    return Promise.resolve()
  }
  // `--json` prints through `printJsonResult`, with `console.log`.
  const log = console.log
  console.log = (line: string) => written.push(`${line}\n`)

  try {
    const { exitCode, errors } = await withCapturedExit(() => renderOverlay({ ...args, write }))

    return { code: exitCode ?? 0, stdout: written.join(''), stderr: errors.map(line => `${line}\n`).join('') }
  } finally {
    console.log = log
  }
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
  const { code, stdout } = await overlay({
    openapi: fixture('openapi/town.yaml'),
    overlays: [fixture('overlays/building-description.yaml')],
    format: 'json'
  })

  assertEquals(code, 0)
  assertEquals(JSON.parse(stdout), await expected('town-building-description'))
  // With lines, as `JSON.stringify(document, null, 2)` writes it.
  assertStringIncludes(stdout, '{\n  "openapi": "3.1.0",\n')
})

Deno.test('skmtc overlay applies more than one --overlay in order, and writes to --output', async () => {
  const output = await Deno.makeTempFile({ suffix: '.json' })

  const { code, stdout } = await overlay({
    document: fixture('openapi/town.yaml'),
    overlays: [fixture('overlays/building-description.yaml'), fixture('overlays/remove-descriptions.yaml')],
    format: 'json',
    output
  })

  assertEquals(code, 0)
  assertEquals(stdout, '')
  // The second overlay removes the description that the first one added.
  assertEquals((await Deno.readTextFile(output)).includes('"description"'), false)

  await Deno.remove(output)
})

Deno.test('skmtc overlay goes on after an action that fails, and --strict exits 1 with no document', async () => {
  const args = { document: fixture('openapi/immutable.yaml'), overlays: [updateString] }
  const message = `Error applying overlay ${updateString}: $.info.version: `

  const loose = await overlay(args)

  assertEquals(loose.code, 0)
  assertStringIncludes(loose.stderr, message)
  assertEquals(parseYaml(loose.stdout), await expected('immutable'))

  const strict = await overlay({ ...args, strict: true })

  assertEquals(strict.code, 1)
  assertStringIncludes(strict.stderr, message)
  assertEquals(strict.stdout, '')

  const quiet = await overlay({ ...args, quiet: true })

  assertEquals(quiet.stderr, '')

  // With --json too, a strict run that failed has no document.
  const strictJson = await overlay({ ...args, strict: true, jsonFlag: true })
  const result = JSON.parse(strictJson.stdout)

  assertEquals(strictJson.code, 1)
  assertEquals([result.failed, result.document], [true, null])
})

Deno.test('skmtc overlay --json prints the report of each overlay and the document', async () => {
  const { code, stdout } = await overlay({
    document: fixture('openapi/town.yaml'),
    overlays: [fixture('overlays/remove-example.yaml')],
    jsonFlag: true
  })

  const result = JSON.parse(stdout)

  assertEquals(code, 0)
  assertEquals(result.failed, false)
  assertEquals(result.overlays, [
    {
      source: fixture('overlays/remove-example.yaml'),
      error: null,
      actions: [
        {
          target: "$.components.schemas.Building.properties['building'].example",
          matches: 1,
          error: null,
          warning: null
        }
      ]
    }
  ])
  assertEquals(result.document, await expected('town-remove-example'))
})

Deno.test('skmtc overlay reads a YAML document as YAML 1.2, and refuses JSON that it cannot read', async () => {
  const dir = await Deno.makeTempDir()

  await Deno.writeTextFile(join(dir, 'dated.yaml'), 'openapi: 3.1.0\nx-date: 2017-07-21\nx-max: .inf\n')
  await Deno.writeTextFile(join(dir, 'half.json'), '{"openapi":"3.1.0","x-half":"\\ud83d"}')

  const overlays = [noChange]

  const yaml = await overlay({ document: join(dir, 'dated.yaml'), overlays })
  const json = await overlay({ document: join(dir, 'dated.yaml'), overlays, format: 'json' })

  // A date with no quotes is a string, and it has quotes in the output, so
  // a YAML 1.1 reader gives a string too.
  assertStringIncludes(yaml.stdout, "x-date: '2017-07-21'\n")
  assertEquals(parseYaml(yaml.stdout), { openapi: '3.1.0', 'x-date': '2017-07-21', 'x-max': null })
  assertEquals(JSON.parse(json.stdout), { openapi: '3.1.0', 'x-date': '2017-07-21', 'x-max': null })

  // Not read as YAML, which would change the string.
  const half = await overlay({ document: join(dir, 'half.json'), overlays })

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
  const twice = await runOverlay(['openapi/town.yaml', '--openapi', 'openapi/town.yaml', '--overlay', noChange])
  const format = await runOverlay(['openapi/town.yaml', '--overlay', noChange, '--format', 'xml'])
  const missing = await runOverlay(['openapi/town.yaml', '--overlay', 'overlays/there-is-none.yaml'])
  const noSuchDocument = await runOverlay(['openapi/there-is-none.yaml', '--overlay', noChange])
  // Exit 1 is only for --strict: a result that cannot be written is exit 2.
  const noSuchFolder = await runOverlay([
    'openapi/town.yaml',
    '--overlay',
    noChange,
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
      JSON.stringify({
        overlay: '1.0.0',
        info: { title: 'T', version: '1' },
        actions: [{ target: '$.info', update: { title: 'cats' } }]
      })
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
