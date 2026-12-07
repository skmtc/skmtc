import { assertEquals, assertRejects, assertStringIncludes, assertThrows } from '@std/assert'
import { join } from '@std/path/join'
import { ClientJson } from '@/lib/client-json.ts'
import {
  toConfigOverlays,
  toHubOverlaysWarning,
  withConfigOverlays
} from '@/lib/config-overlays.ts'
import { resolveFreshArtifacts } from '@/lib/resolve-fresh-artifacts.ts'
import { Manager } from '@/lib/manager.ts'
import { OverlayError } from '@/lib/overlay-headless.ts'
import { ConfigValidationError } from '@/lib/parse-or-explain.ts'
import { toGenerateLocalArgs } from '@/lib/to-generate-local-args.ts'
import { toOverlayWatchPaths, toRunOverlays } from '@/lib/to-schema-contents.ts'
import { captureConsole, withConfigRoot } from '@/tests/config-files.mock.ts'

const openapi = {
  openapi: '3.1.0',
  info: { title: 'pets', version: '1' },
  paths: {},
  components: { schemas: { Pet: { type: 'object', properties: { status: { type: 'string' } } } } }
}

const statusEnum = {
  overlay: '1.0.0',
  info: { title: 'status', version: '1' },
  actions: [
    { target: '$.components.schemas.Pet.properties.status', update: { enum: ['open', 'closed'] } }
  ]
}

const newTitle = {
  overlay: '1.0.0',
  info: { title: 'title', version: '1' },
  actions: [{ target: '$.info', update: { title: 'cats' } }]
}

/** The schema that `skmtc generate` reads for the project, with the lines it prints on stderr. */
const readSchema = async (projectName: string, overlays?: string[]) => {
  const { value, stderr } = await captureConsole(() =>
    toGenerateLocalArgs({ projectName, schemaSourceString: undefined, watch: undefined, overlays })
  )

  if (!value) {
    throw new Error(`no generate args for ${projectName}`)
  }

  return { document: JSON.parse(value.schemaContents), fileType: value.fileType, stderr }
}

const config = (overlays?: unknown) => ({
  'skmtc.config.json': { source: 'openapi.json', overlays, settings: { basePath: 'src' } }
})

Deno.test('generate applies the overlays of the config to the schema, in order', async () => {
  await withConfigRoot({ pets: config(['status.json', 'overlays/title.yaml']) }, async ({ tempRoot }) => {
    await Deno.writeTextFile(join(tempRoot, 'openapi.json'), JSON.stringify(openapi))
    await Deno.writeTextFile(join(tempRoot, 'status.json'), JSON.stringify(statusEnum))
    await Deno.mkdir(join(tempRoot, 'overlays'))
    await Deno.writeTextFile(
      join(tempRoot, 'overlays', 'title.yaml'),
      'overlay: 1.0.0\ninfo:\n  title: T\n  version: 1.0.0\nactions:\n  - target: $.info\n    update:\n      title: cats\n'
    )

    const { document, fileType, stderr } = await readSchema('pets')

    assertEquals(document.components.schemas.Pet.properties.status, {
      type: 'string',
      enum: ['open', 'closed']
    })
    assertEquals(document.info.title, 'cats')
    assertEquals(fileType, 'json')
    assertEquals(stderr, [])
  })
})

Deno.test('generate reads the schema as it is when the config has no overlays', async () => {
  await withConfigRoot({ pets: config() }, async ({ tempRoot }) => {
    await Deno.writeTextFile(join(tempRoot, 'openapi.json'), JSON.stringify(openapi))

    assertEquals((await readSchema('pets')).document, openapi)
  })
})

Deno.test('generate uses the --overlay flags in place of the overlays of the config', async () => {
  await withConfigRoot({ pets: config(['status.json']) }, async ({ tempRoot }) => {
    await Deno.writeTextFile(join(tempRoot, 'openapi.json'), JSON.stringify(openapi))
    await Deno.writeTextFile(join(tempRoot, 'status.json'), JSON.stringify(statusEnum))
    await Deno.writeTextFile(join(tempRoot, 'title.json'), JSON.stringify(newTitle))

    const { document } = await readSchema('pets', ['title.json'])

    assertEquals(document.info.title, 'cats')
    assertEquals(document.components.schemas.Pet.properties.status, { type: 'string' })
  })
})

Deno.test('generate warns for a target that matches nothing and goes on', async () => {
  await withConfigRoot({ pets: config(['stale.json']) }, async ({ tempRoot }) => {
    await Deno.writeTextFile(join(tempRoot, 'openapi.json'), JSON.stringify(openapi))
    await Deno.writeTextFile(
      join(tempRoot, 'stale.json'),
      JSON.stringify({ overlay: '1.0.0',
      info: { title: 'T', version: '1' }, actions: [{ target: '$.components.schemas.Gone', remove: true }] })
    )

    const { document, stderr } = await readSchema('pets')

    assertEquals(document, openapi)
    assertEquals(stderr, [
      'Warning: overlay stale.json: the target $.components.schemas.Gone matched nothing'
    ])
  })
})

Deno.test('generate stops for an action that fails, and for an overlay that it cannot read', async () => {
  await withConfigRoot({ fails: config(['fails.json']), missing: config(['missing.json']) }, async ({ tempRoot }) => {
    await Deno.writeTextFile(join(tempRoot, 'openapi.json'), JSON.stringify(openapi))
    await Deno.writeTextFile(
      join(tempRoot, 'fails.json'),
      JSON.stringify({ overlay: '1.0.0',
      info: { title: 'T', version: '1' }, actions: [{ target: '$.info.title', update: { a: 1 } }] })
    )

    const failed = await assertRejects(() => readSchema('fails'), OverlayError)

    assertStringIncludes(failed.message, 'fails.json: $.info.title: Cannot apply an update to a value that is not an object or an array. An Overlay 1.1 or later can')

    await assertRejects(() => readSchema('missing'), OverlayError, 'could not read the overlay missing.json')
  })
})

Deno.test('generate names overlays that are not a list of strings', async () => {
  await withConfigRoot({ pets: config('status.json') }, async ({ tempRoot }) => {
    await Deno.writeTextFile(join(tempRoot, 'openapi.json'), JSON.stringify(openapi))

    // Not `undefined`, which `generate` reads as a project with no config.
    const error = await assertRejects(() => readSchema('pets'), ConfigValidationError)

    assertStringIncludes(error.message, 'overlays')
  })
})

Deno.test('toRunOverlays takes the flags when there is one, and the config when there is none', () => {
  assertEquals(toRunOverlays({ flags: ['flag.yaml'], config: ['config.yaml'] }), ['flag.yaml'])
  assertEquals(toRunOverlays({ flags: [], config: ['config.yaml'] }), ['config.yaml'])
  assertEquals(toRunOverlays({ flags: undefined, config: ['config.yaml'] }), ['config.yaml'])
  assertEquals(toRunOverlays({ flags: undefined, config: undefined }), [])
})

Deno.test('toOverlayWatchPaths gives the local overlays, from the Skmtc root', async () => {
  await withConfigRoot({ pets: config() }, () => {
    const root = Deno.cwd()

    assertEquals(
      toOverlayWatchPaths(['fixes.yaml', 'https://example.com/names.yaml', '/tmp/absolute.yaml']),
      [join(root, 'fixes.yaml'), '/tmp/absolute.yaml']
    )
    assertEquals(toOverlayWatchPaths(undefined), [])
  })
})

Deno.test('toHubOverlaysWarning warns only for a config with overlays', () => {
  assertEquals(toHubOverlaysWarning(undefined), undefined)
  assertEquals(toHubOverlaysWarning([]), undefined)
  assertStringIncludes(toHubOverlaysWarning(['fixes.yaml']) ?? '', 'skmtc-hub does not apply overlays yet')
})

Deno.test('status and clean name an overlay that fails, and go on with no fresh artifacts', async () => {
  await withConfigRoot({ pets: config(['missing.json']) }, async ({ tempRoot }) => {
    await Deno.writeTextFile(join(tempRoot, 'openapi.json'), JSON.stringify(openapi))

    const { value, stderr } = await captureConsole(() =>
      resolveFreshArtifacts({
        schemaSourceString: 'openapi.json',
        overlays: ['missing.json'],
        clientSettings: undefined,
        stackUrl: undefined,
        buildBundle: undefined
      })
    )

    assertEquals(value, null)
    assertEquals(stderr.length, 1)
    assertStringIncludes(stderr[0], 'Warning: could not read the overlay missing.json')
  })
})

Deno.test('toConfigOverlays refuses overlays that are not a list of strings', () => {
  assertEquals(toConfigOverlays({ settings: {} }, 'config'), undefined)
  assertEquals(toConfigOverlays({ overlays: ['a.yaml'] }, 'config'), ['a.yaml'])
  assertThrows(() => toConfigOverlays({ overlays: 'a.yaml' }, 'config'), ConfigValidationError)
  assertThrows(() => toConfigOverlays({ overlays: [1] }, 'config'), ConfigValidationError)
})

Deno.test('withConfigOverlays puts overlays after source', () => {
  assertEquals(
    Object.keys(withConfigOverlays({ source: 'a', settings: {} }, ['b']) ?? {}),
    ['source', 'overlays', 'settings']
  )
  assertEquals(Object.keys(withConfigOverlays({ settings: {} }, ['b']) ?? {}), ['overlays', 'settings'])
  assertEquals(withConfigOverlays({ settings: {} }, undefined), { settings: {} })
})

Deno.test('a command that writes the config keeps its overlays', async () => {
  await withConfigRoot({ pets: config(['status.json']) }, async ({ settingsPath, readFile }) => {
    const clientJson = await ClientJson.open({
      path: join(settingsPath('pets'), 'skmtc.config.json'),
      manager: new Manager()
    })

    assertEquals(clientJson.overlays, ['status.json'])

    clientJson.updateContents({ source: 'other.json' })
    await clientJson.write()

    assertEquals(JSON.parse(readFile('pets', 'skmtc.config.json') ?? ''), {
      source: 'other.json',
      overlays: ['status.json'],
      settings: { basePath: 'src' }
    })
  })
})
