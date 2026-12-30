import { assertEquals } from '@std/assert'
import { join } from '@std/path/join'
import { toConfigJsonSchema } from '@skmtc/core/ConfigJsonSchema'
import { type EnrichmentSource, toEnrichmentDescriptor } from '@skmtc/core/EnrichmentDescriptor'
import * as v from 'valibot'
import type { SupportedSubjects } from '@skmtc/core/SupportedSubjects'
import type { DescribeResponse } from '@/lib/describe-worker.ts'
import {
  ensureConfigSchemaRef,
  syncConfigSchema,
  syncRunConfigSchema,
  toConfigSchemaLine,
  toConfigSchemaPath
} from '@/lib/config-schema.ts'

/**
 * These tests are the specification of how the schema file is kept: when it
 * is written, when it is left alone, and what is said about it.
 */

const form: EnrichmentSource = {
  id: '@acme/gen-form',
  type: 'oasOperation',
  supportsVariant: () => false,
  toEnrichmentSchema: () =>
    v.object({
      subject: v.optional(v.object({ title: v.optional(v.string()) })),
      generator: v.undefined(),
      stack: v.undefined()
    })
}

const wideForm: EnrichmentSource = {
  id: '@acme/gen-form',
  type: 'oasOperation',
  supportsVariant: () => false,
  toEnrichmentSchema: () =>
    v.object({
      subject: v.optional(
        v.object({ title: v.optional(v.string()), columns: v.optional(v.number()) })
      ),
      generator: v.undefined(),
      stack: v.undefined()
    })
}

const petSubjects: SupportedSubjects = {
  '@acme/gen-form': { type: 'oasOperation', operations: [{ path: '/pets', method: 'post' }] }
}

type StackArgs = {
  generator?: EnrichmentSource
  subjects?: SupportedSubjects
}

/** What the worker answers for a stack of one generator. */
const toDescribed = (
  { generator = form, subjects = petSubjects }: StackArgs = {},
  overrides: Partial<DescribeResponse> = {}
): DescribeResponse => ({
  subjects,
  descriptors: [toEnrichmentDescriptor(generator)],
  configSchema: toConfigJsonSchema({ generators: [generator], subjects }),
  enrichmentDefaults: {},
  parseIssues: [],
  ...overrides
})

type WithProjectFn = (projectPath: string) => Promise<void>

const withProject = async (fn: WithProjectFn): Promise<void> => {
  const projectPath = await Deno.makeTempDir()

  try {
    await Deno.mkdir(join(projectPath, '.settings'))
    await fn(projectPath)
  } finally {
    await Deno.remove(projectPath, { recursive: true })
  }
}

const toArgs = (projectPath: string, described: DescribeResponse) => ({
  projectPath,
  bundlePath: 'unused',
  schemaContents: '{}',
  fileType: 'json' as const,
  clientSettings: undefined,
  describeFn: () => Promise.resolve(described)
})

const readSchemaFile = async (projectPath: string): Promise<string | undefined> => {
  try {
    return await Deno.readTextFile(toConfigSchemaPath(projectPath))
  } catch {
    return undefined
  }
}

Deno.test('the first sync writes the file, and a second sync with the same inputs writes nothing', async () => {
  await withProject(async projectPath => {
    const first = await syncConfigSchema(toArgs(projectPath, toDescribed()))
    assertEquals(first.type, 'created')

    const written = await Deno.stat(toConfigSchemaPath(projectPath))
    const second = await syncConfigSchema(toArgs(projectPath, toDescribed()))
    const after = await Deno.stat(toConfigSchemaPath(projectPath))

    assertEquals(second.type, 'current')
    // The trap: a write of the same text still changes the file's time, and
    // a watcher or a build cache then sees a change that is not one.
    assertEquals(after.mtime, written.mtime)
    assertEquals(toConfigSchemaLine(second), undefined)
  })
})

Deno.test('a new operation in the API is named as the cause, and the stack is not', async () => {
  await withProject(async projectPath => {
    await syncConfigSchema(toArgs(projectPath, toDescribed()))

    const moreOperations = toDescribed({
      subjects: {
        '@acme/gen-form': {
          type: 'oasOperation',
          operations: [
            { path: '/pets', method: 'post' },
            { path: '/owners', method: 'post' }
          ]
        }
      }
    })
    const sync = await syncConfigSchema(toArgs(projectPath, moreOperations))

    assertEquals(sync, { type: 'updated', path: toConfigSchemaPath(projectPath), causes: ['api'] })
    assertEquals(toConfigSchemaLine(sync), 'Config schema updated: API changed')
  })
})

Deno.test('a new setting of a generator is named as the cause, and the API is not', async () => {
  await withProject(async projectPath => {
    await syncConfigSchema(toArgs(projectPath, toDescribed()))

    const sync = await syncConfigSchema(
      toArgs(projectPath, toDescribed({ generator: wideForm }))
    )

    assertEquals(sync.type === 'updated' && sync.causes, ['stack'])
    assertEquals(toConfigSchemaLine(sync), 'Config schema updated: generator settings changed')
  })
})

Deno.test('check reports a file that is out of date and leaves it as it is', async () => {
  await withProject(async projectPath => {
    const missing = await syncConfigSchema({ ...toArgs(projectPath, toDescribed()), check: true })

    assertEquals(missing.type, 'stale')
    assertEquals(await readSchemaFile(projectPath), undefined)

    await syncConfigSchema(toArgs(projectPath, toDescribed()))
    const before = await readSchemaFile(projectPath)

    const stale = await syncConfigSchema({
      ...toArgs(projectPath, toDescribed({ generator: wideForm })),
      check: true
    })

    assertEquals(stale.type, 'stale')
    assertEquals(await readSchemaFile(projectPath), before)
  })
})

Deno.test('a bundle with an older core gives no schemas: nothing is written, and the line says why', async () => {
  await withProject(async projectPath => {
    const sync = await syncConfigSchema(
      toArgs(projectPath, toDescribed({}, { configSchema: undefined }))
    )

    assertEquals(sync.type, 'unavailable')
    assertEquals(await readSchemaFile(projectPath), undefined)
    assertEquals(
      toConfigSchemaLine(sync),
      "Config schema not updated: the project's @skmtc/core is before 0.85.1, which cannot make the schema of the config"
    )
  })
})

Deno.test('a pass that gives no subjects does not replace a good schema with one that refuses every subject', async () => {
  await withProject(async projectPath => {
    await syncConfigSchema(toArgs(projectPath, toDescribed()))
    const before = await readSchemaFile(projectPath)

    // The pass fails open, for a document that cannot be parsed and for an
    // `isSupported` that throws: no subjects at all, and an issue that says why.
    const sync = await syncConfigSchema(
      toArgs(
        projectPath,
        toDescribed(
          { subjects: {} },
          {
            parseIssues: [
              {
                protocol: 'oas',
                level: 'error',
                type: 'RUN_FAILED',
                location: '',
                message: 'isSupported of @acme/gen-form: boom'
              }
            ]
          }
        )
      )
    )

    assertEquals(sync, {
      type: 'unavailable',
      reason: 'the supported subjects could not be read: isSupported of @acme/gen-form: boom'
    })
    assertEquals(await readSchemaFile(projectPath), before)
  })
})

Deno.test('a describe pass that throws does not throw out of the sync', async () => {
  await withProject(async projectPath => {
    const sync = await syncConfigSchema({
      ...toArgs(projectPath, toDescribed()),
      describeFn: () => Promise.reject(new Error('worker crashed'))
    })

    assertEquals(sync, { type: 'unavailable', reason: 'worker crashed' })
  })
})

Deno.test('the sync asks about the document with the parse settings only', async () => {
  await withProject(async projectPath => {
    const seen: unknown[] = []

    await syncConfigSchema({
      ...toArgs(projectPath, toDescribed()),
      clientSettings: {
        basePath: 'src',
        parse: { allOf: 'latestWins' },
        enrichments: { '@acme/gen-form': {} },
        skip: ['@acme/gen-form']
      },
      describeFn: args => {
        seen.push(args.clientSettings)
        return Promise.resolve(toDescribed())
      }
    })

    // The trap: with `skip` or `enrichments` sent, the schema would depend on
    // the config that it describes.
    assertEquals(seen, [{ parse: { allOf: 'latestWins' }, system: undefined }])
  })
})

Deno.test('the config gets `$schema` first, and a config that names another schema keeps it', async () => {
  await withProject(async projectPath => {
    const configPath = join(projectPath, '.settings', 'skmtc.config.json')

    await Deno.writeTextFile(configPath, '{\n  "source": "openapi.json",\n  "settings": {}\n}\n')
    assertEquals(await ensureConfigSchemaRef(projectPath), true)
    assertEquals(
      await Deno.readTextFile(configPath),
      '{\n  "$schema": "./config.schema.json",\n  "source": "openapi.json",\n  "settings": {}\n}\n'
    )

    const hosted = '{\n  "$schema": "https://skmtc.dev/@acme/api/config.schema.json",\n  "settings": {}\n}\n'
    await Deno.writeTextFile(configPath, hosted)
    assertEquals(await ensureConfigSchemaRef(projectPath), false)
    assertEquals(await Deno.readTextFile(configPath), hosted)
  })
})

Deno.test('a real worker describes the stack: the schema names its generators, subjects and settings', async () => {
  await withProject(async projectPath => {
    const document = {
      openapi: '3.0.0',
      info: { title: 'T', version: '1' },
      paths: {
        '/pets': {
          get: { responses: { '200': { description: 'ok' } } },
          post: { responses: { '200': { description: 'ok' } } }
        }
      },
      components: { schemas: { Pet: { type: 'object' } } }
    }

    const sync = await syncConfigSchema({
      projectPath,
      bundlePath: new URL('../tests/fixtures/config-schema-worker.ts', import.meta.url).href,
      schemaContents: JSON.stringify(document),
      fileType: 'json',
      clientSettings: undefined
    })

    assertEquals(sync.type, 'created')

    const schema = JSON.parse((await readSchemaFile(projectPath)) ?? '{}')
    const enrichments = schema.properties.settings.properties.enrichments.properties

    // `gen-form` supports `post` only, so `get` is not a key of `/pets`.
    assertEquals(Object.keys(enrichments['@acme/gen-form'].properties['/pets'].properties), ['post'])
    assertEquals(Object.keys(enrichments['@acme/gen-model'].properties), ['Pet'])
    assertEquals(schema.$defs['@acme/gen-form.subject'].properties.title, {
      type: 'string',
      description: 'The heading of the form.'
    })
    // The CLI's own key of the config file.
    assertEquals(schema.properties.overlays, { type: 'array', items: { type: 'string' } })
  })
})

Deno.test('a schema file that a formatter or a checkout changed, with the same content, is up to date', async () => {
  await withProject(async projectPath => {
    await syncConfigSchema(toArgs(projectPath, toDescribed()))

    const path = toConfigSchemaPath(projectPath)
    const written = await Deno.readTextFile(path)

    // The trap: the file is committed. A formatter puts short lists on one
    // line, and Git with `autocrlf` gives CRLF line ends. A comparison of the
    // text then calls a correct file out of date: `--check` fails in CI, and
    // each run writes the file again.
    for (const changed of [JSON.stringify(JSON.parse(written)), written.replaceAll('\n', '\r\n')]) {
      await Deno.writeTextFile(path, changed)

      const check = await syncConfigSchema({ ...toArgs(projectPath, toDescribed()), check: true })
      const sync = await syncConfigSchema(toArgs(projectPath, toDescribed()))
      const after = await Deno.readTextFile(path)

      assertEquals(check.type, 'current')
      assertEquals(sync.type, 'current')
      // Nothing was written: the file is still as the formatter left it.
      assertEquals(after, changed)
    }
  })
})

Deno.test('an `isSupported` that reads enrichments is named, and the user is not told to fix the config', async () => {
  await withProject(async projectPath => {
    const configPath = join(projectPath, '.settings', 'skmtc.config.json')
    await Deno.writeTextFile(configPath, '{ "settings": {} }')

    // A real worker and a real error of the engine. Its message says "Fix them
    // in skmtc.config.json", which is wrong here: this step does not send the
    // enrichments, so the config can be right and a run can work.
    const sync = await syncConfigSchema({
      projectPath,
      bundlePath: new URL('../tests/fixtures/reads-enrichments-worker.ts', import.meta.url).href,
      schemaContents: JSON.stringify({
        openapi: '3.0.0',
        info: { title: 'T', version: '1' },
        paths: { '/pets': { post: { responses: { '200': { description: 'ok' } } } } }
      }),
      fileType: 'json',
      clientSettings: undefined
    })

    assertEquals(sync, {
      type: 'unavailable',
      reason:
        'a generator reads its enrichments in `isSupported` (toSupportedSubjects:generate:@acme/gen-form). ' +
        'This step asks which subjects each generator supports, without the enrichments of the config. ' +
        'That is a fault of the generator, not of the config'
    })
  })
})

Deno.test('a run makes the schema for the document of the config only, and points the config at a new file', async () => {
  await withProject(async projectPath => {
    const configPath = join(projectPath, '.settings', 'skmtc.config.json')
    const config = '{\n  "settings": {}\n}\n'
    await Deno.writeTextFile(configPath, config)

    const args = toArgs(projectPath, toDescribed())

    // The trap: `generate <project> <another-schema>` would replace the
    // committed schema with one for that other API.
    const other = await syncRunConfigSchema({ ...args, isConfigDocument: false })
    // A run on a deployed stack has no bundle to describe.
    const deployed = await syncRunConfigSchema({ ...args, bundlePath: undefined, isConfigDocument: true })

    assertEquals([other, deployed], [undefined, undefined])
    assertEquals(await readSchemaFile(projectPath), undefined)
    assertEquals(await Deno.readTextFile(configPath), config)

    const sync = await syncRunConfigSchema({ ...args, isConfigDocument: true })

    assertEquals(sync?.type, 'created')
    assertEquals(
      await Deno.readTextFile(configPath),
      '{\n  "$schema": "./config.schema.json",\n  "settings": {}\n}\n'
    )
  })
})
