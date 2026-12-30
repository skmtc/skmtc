import * as v from 'valibot'
import { assertEquals, assertMatch, assertStringIncludes } from '@std/assert'
import { basename, dirname, fromFileUrl, join, relative, resolve } from '@std/path'

/**
 * End-to-end smoke test for the schema → CLI → output pipeline.
 *
 * Builds a self-contained project in a temp dir (deno.json + worker.ts
 * + bundle.js), drops a fixture schema next to it, and shells out to
 * `cli/mod.ts generate <project> <schema>` via `Deno.Command`. The tests
 * check which stream a parse warning's log line goes to, with and without
 * `--json`, how a schema URL that answers with an error fails, and which
 * errors in the document or in a generator make the command exit 1.
 *
 * Slow (one bundle build per test run, ~1s) but full end-to-end —
 * catches any wire-shape regression in the worker → host channel
 * that unit tests would miss.
 */

const TEST_DIR = dirname(fromFileUrl(import.meta.url))
const CLI_DIR = resolve(TEST_DIR, '..')
const CLI_MOD = join(CLI_DIR, 'mod.ts')
const CLI_DENO_JSON = join(CLI_DIR, 'deno.json')
const WORKSPACE_DIR = resolve(CLI_DIR, '..')

// `.fixtures/` is gitignored — pure throwaway state.
const FIXTURES_DIR = join(TEST_DIR, '.fixtures')

/** The workspace members `skmtc generate` pins in the project, by directory. */
const LINKED_MEMBERS = ['core', 'worker']

const PROJECT_NAME = 'cli-smoke'

/**
 * The fixture project's `deno.json`: only `links` to the workspace
 * members, so the `jsr:` pins `skmtc generate` adds resolve to the
 * workspace code, not to JSR.
 *
 * Deno ignores the parent workspace for a `deno.json` that isn't a
 * member, so once the project has one, the workspace no longer
 * resolves `@skmtc/*` for `deno bundle` or `deno info`.
 */
const toFixtureDenoJson = (projectPath: string): string =>
  JSON.stringify(
    {
      imports: { '@fake/gen-minimal': './gen-minimal/mod.ts' },
      workspace: ['./gen-minimal'],
      links: LINKED_MEMBERS.map(directory =>
        relative(projectPath, join(WORKSPACE_DIR, directory)).replaceAll('\\', '/')
      )
    },
    null,
    2
  )

// Minimal inline model generator. Emits one stub TypeScript type per
// registered schema (so the CLI summary reports "Generated N files
// in …"). Lives in the fixture so the smoke test has no dependency
// on the sibling `skmtc-generators` repo.
const FIXTURE_GENERATOR = `
import { emptyEnrichmentSchema, toModelEntry } from '@skmtc/core'
import type { EmptyEnrichments } from '@skmtc/core'
import { toTsModelProjectionBase } from '@skmtc/lang-typescript'

const ModelBase = toTsModelProjectionBase<EmptyEnrichments>({
  id: '@fake/gen-minimal',
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath('@/types/' + ref.refName + '.ts')
})

class FakeProjection extends ModelBase {
  toString() {
    return '{ stub: true }'
  }
}

export default toModelEntry({
  id: '@fake/gen-minimal',
  transform: ({ context, ref }) => {
    context.insert({ projection: FakeProjection, ref })
  },
  toEnrichmentSchema: () => emptyEnrichmentSchema
})
`

/**
 * An operation generator that writes one file for each operation, and throws
 * for the operation with the id `throws`.
 */
const FIXTURE_OPERATION_GENERATOR = `
import { emptyEnrichmentSchema, toOasOperationEntry } from '@skmtc/core'
import type { EmptyEnrichments } from '@skmtc/core'
import { toTsOasOperationProjectionBase } from '@skmtc/lang-typescript'

const OperationBase = toTsOasOperationProjectionBase<EmptyEnrichments>({
  id: '@fake/gen-minimal',
  toIdentifierName: ({ operation }) => operation.operationId.valueOr('unnamed'),
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath: ({ operation, toWorkspacePath }) =>
    toWorkspacePath('@/operations/' + operation.operationId.valueOr('unnamed') + '.ts')
})

class FakeProjection extends OperationBase {
  toString() {
    return '{ stub: true }'
  }
}

export default toOasOperationEntry({
  id: '@fake/gen-minimal',
  transform: ({ context, operation }) => {
    if (operation.operationId.valueOr('unnamed') === 'throws') {
      throw new Error('this generator cannot write the operation')
    }

    context.insert({ projection: FakeProjection, operation })
  },
  toEnrichmentSchema: () => emptyEnrichmentSchema
})
`

type FixtureSettings = { basePath: string; include?: Record<string, unknown>[] }

const FIXTURE_SETTINGS: FixtureSettings = { basePath: './generated' }

/**
 * An OpenAPI document with one parse warning: a property OpenAPI does not
 * define on a schema (`UNEXPECTED_PROPERTY`).
 */
const WARNING_SCHEMA = {
  fileName: 'schema.json',
  contents: JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Parse warning', version: '1.0.0' },
    paths: {},
    components: {
      schemas: {
        User: {
          type: 'object',
          notAKeyword: true,
          properties: { name: { type: 'string' } }
        }
      }
    }
  })
}

type SetupOptions = {
  schema?: { fileName: string; contents: string }
  /** The source of the fixture's one generator, `@fake/gen-minimal`. */
  generator?: string
  settings?: FixtureSettings
}

type SetupResult = {
  /** Acts as the SKMTC root for the CLI invocation (contains `.skmtc/`). */
  fixtureRoot: string
  schemaPath: string
  configPath: string
}

/**
 * Build the fixture project under `cli/tests/.fixtures/<unique>/`. The
 * `<unique>` segment gives each smoke test its own directory, so they
 * do not collide.
 */
const setup = async (
  uniqueSuffix: string,
  {
    schema = WARNING_SCHEMA,
    generator = FIXTURE_GENERATOR,
    settings = FIXTURE_SETTINGS
  }: SetupOptions = {}
): Promise<SetupResult> => {
  const fixtureRoot = join(FIXTURES_DIR, `${PROJECT_NAME}-${uniqueSuffix}`)
  // Wipe any leftover state from a previous interrupted run.
  await Deno.remove(fixtureRoot, { recursive: true }).catch(() => {})

  const projectPath = join(fixtureRoot, '.skmtc', PROJECT_NAME)
  const settingsPath = join(projectPath, '.settings')
  await Deno.mkdir(settingsPath, { recursive: true })

  const generatorPath = join(projectPath, 'gen-minimal')
  await Deno.mkdir(generatorPath)
  await Deno.writeTextFile(join(generatorPath, 'mod.ts'), generator)
  await Deno.writeTextFile(
    join(generatorPath, 'deno.json'),
    JSON.stringify({ name: '@fake/gen-minimal', version: '0.0.1', exports: './mod.ts' })
  )
  const configPath = join(settingsPath, 'client.json')
  await Deno.writeTextFile(configPath, JSON.stringify({ settings }, null, 2))
  await Deno.writeTextFile(join(projectPath, 'deno.json'), toFixtureDenoJson(projectPath))

  const schemaPath = join(fixtureRoot, schema.fileName)
  await Deno.writeTextFile(schemaPath, schema.contents)

  return { fixtureRoot, schemaPath, configPath }
}

const teardown = async (fixtureRoot: string): Promise<void> => {
  await Deno.remove(fixtureRoot, { recursive: true }).catch(() => {})
}

type CliOutput = { code: number; stdout: string; stderr: string }

/** Runs a command of the CLI in the fixture and returns its exit code, stdout and stderr. */
const runCli = async (fixtureRoot: string, args: string[]): Promise<CliOutput> => {
  const output = await new Deno.Command(Deno.execPath(), {
    args: ['run', '--allow-all', '--config', CLI_DENO_JSON, CLI_MOD, ...args],
    cwd: fixtureRoot,
    stdout: 'piped',
    stderr: 'piped'
  }).output()

  return {
    code: output.code,
    stdout: new TextDecoder().decode(output.stdout),
    stderr: new TextDecoder().decode(output.stderr)
  }
}

/** Runs `generate` on the fixture project, and does not throw when it fails. */
const runGenerateCommand = (
  fixtureRoot: string,
  schemaPath: string,
  extraArgs: string[] = []
): Promise<CliOutput> => runCli(fixtureRoot, ['generate', PROJECT_NAME, schemaPath, ...extraArgs])

/** Runs `generate` on the fixture project; throws when it fails. */
const runGenerate = async (
  fixtureRoot: string,
  schemaPath: string,
  extraArgs: string[] = []
): Promise<{ stdout: string; stderr: string }> => {
  const { code, stdout, stderr } = await runGenerateCommand(fixtureRoot, schemaPath, extraArgs)

  if (code !== 0) {
    throw new Error(`CLI failed.\nstdout:\n${stdout}\nstderr:\n${stderr}`)
  }

  return { stdout, stderr }
}

Deno.test({
  name: 'CLI smoke - generate --json with a parse warning writes only JSON to stdout',
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const { fixtureRoot, schemaPath } = await setup('json-warning')
    try {
      const { stdout, stderr } = await runGenerate(fixtureRoot, schemaPath, ['--json'])

      // All of stdout is one JSON object.
      const result: { parseIssues: { type: string; level: string }[] } = JSON.parse(stdout)
      assertEquals(
        result.parseIssues.some(
          ({ type, level }) => type === 'UNEXPECTED_PROPERTY' && level === 'warning'
        ),
        true
      )

      // The run's log lines go to stderr.
      assertStringIncludes(stderr, '[WARN]')
    } finally {
      await teardown(fixtureRoot)
    }
  }
})

Deno.test({
  name: 'CLI smoke - generate in text mode writes parse warnings to stderr',
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const { fixtureRoot, schemaPath } = await setup('text-warning')
    try {
      const { stdout, stderr } = await runGenerate(fixtureRoot, schemaPath)

      assertStringIncludes(stdout, 'Generated')
      assertStringIncludes(stdout, 'files under')
      assertEquals(stdout.includes(' tokens, '), false)
      assertStringIncludes(stderr, '[WARN]')
      assertEquals(stdout.includes('[WARN]'), false)

      // With --count-tokens, mod.ts passes the flag through and the line
      // names the count.
      const counted = await runGenerate(fixtureRoot, schemaPath, ['--count-tokens'])

      assertMatch(counted.stdout, /Generated \d[\d,]* tokens, /)
    } finally {
      await teardown(fixtureRoot)
    }
  }
})

const configFile = v.object({ $schema: v.string(), source: v.string() })

/** The parts of a config schema that say which generator takes which models. */
const configSchemaFile = v.object({
  properties: v.object({
    settings: v.object({
      properties: v.object({
        enrichments: v.object({ properties: v.record(v.string(), v.unknown()) }),
        include: v.object({ items: v.unknown() })
      })
    })
  })
})

Deno.test({
  name: 'CLI smoke - the first generate --save gives the project a config schema that --check accepts',
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const { fixtureRoot, configPath } = await setup('save-config-schema')
    const readJson = async (path: string): Promise<unknown> => JSON.parse(await Deno.readTextFile(path))

    try {
      // The config has no `source`, as `init` leaves it.
      const { stdout } = await runGenerate(fixtureRoot, 'schema.json', ['--save'])

      assertStringIncludes(stdout, 'Config schema written: ')
      assertEquals(v.parse(configFile, await readJson(configPath)), {
        $schema: './config.schema.json',
        source: 'schema.json'
      })

      const schemaPath = join(dirname(configPath), 'config.schema.json')
      const { settings } = v.parse(configSchemaFile, await readJson(schemaPath)).properties

      assertEquals(Object.keys(settings.properties.enrichments.properties), ['@fake/gen-minimal'])
      // The model of the document that was saved.
      assertStringIncludes(JSON.stringify(settings.properties.include), '"User"')

      const check = await runCli(fixtureRoot, ['config-schema', PROJECT_NAME, '--check', '--json'])

      assertEquals(check.code, 0)
      assertEquals(JSON.parse(check.stdout).type, 'current')
    } finally {
      await teardown(fixtureRoot)
    }
  }
})

const generatedResult = v.object({
  type: v.literal('generated'),
  files: v.array(v.string()),
  errors: v.array(v.array(v.string())),
  parseIssues: v.array(
    v.object({
      level: v.string(),
      type: v.string(),
      location: v.string(),
      message: v.string(),
      leftOut: v.optional(v.boolean())
    })
  )
})

const toGeneratedResult = (stdout: string) => v.parse(generatedResult, JSON.parse(stdout))

const toOperation = (operationId: string) => ({
  operationId,
  responses: { '200': { description: 'ok' } }
})

/** A document with one valid operation, and one whose parameter has a wrong `in`. */
const INVALID_OPERATION_SCHEMA = {
  fileName: 'schema.json',
  contents: JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Invalid operation', version: '1.0.0' },
    paths: {
      '/good': { get: toOperation('good') },
      '/bad/{id}': {
        get: {
          ...toOperation('bad'),
          parameters: [{ name: 'id', in: 'nowhere', schema: { type: 'string' } }]
        }
      }
    }
  })
}

Deno.test({
  name: 'CLI smoke - generate --json exits 0 when the only invalid operation is left out, and --save stores the source',
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const { fixtureRoot, schemaPath, configPath } = await setup('left-out', {
      schema: INVALID_OPERATION_SCHEMA,
      generator: FIXTURE_OPERATION_GENERATOR,
      settings: {
        ...FIXTURE_SETTINGS,
        include: [{ '@fake/gen-minimal': { '/good': { get: [] } } }]
      }
    })
    try {
      const { code, stdout, stderr } = await runGenerateCommand(fixtureRoot, schemaPath, [
        '--json',
        '--save'
      ])

      assertEquals(code, 0, stderr)

      const { files, errors, parseIssues } = toGeneratedResult(stdout)

      assertEquals(files.map(file => basename(file)), ['good.generated.ts'])
      assertEquals(errors, [])
      assertEquals(
        parseIssues.map(({ level, type, leftOut }) => ({ level, type, leftOut })),
        [{ level: 'error', type: 'INVALID_OPERATION', leftOut: true }]
      )
      assertStringIncludes(parseIssues[0].location, 'paths:/bad/{id}:get')
      assertEquals(JSON.parse(await Deno.readTextFile(configPath)).source, schemaPath)
    } finally {
      await teardown(fixtureRoot)
    }
  }
})

Deno.test({
  name: 'CLI smoke - generate --json exits 1 when a generator takes the invalid operation',
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const { fixtureRoot, schemaPath } = await setup('invalid-operation', {
      schema: INVALID_OPERATION_SCHEMA,
      generator: FIXTURE_OPERATION_GENERATOR
    })
    try {
      const { code, stdout } = await runGenerateCommand(fixtureRoot, schemaPath, ['--json'])
      const { files, parseIssues } = toGeneratedResult(stdout)

      assertEquals(code, 1)
      assertEquals(files.map(file => basename(file)), ['good.generated.ts'])
      assertEquals(
        parseIssues.map(({ level, type, leftOut }) => ({ level, type, leftOut })),
        [{ level: 'error', type: 'INVALID_OPERATION', leftOut: undefined }]
      )
    } finally {
      await teardown(fixtureRoot)
    }
  }
})

Deno.test({
  name: 'CLI smoke - generate --json exits 1 when a generator throws, and names the subject and the error',
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const { fixtureRoot, schemaPath } = await setup('generator-throws', {
      schema: {
        fileName: 'schema.json',
        contents: JSON.stringify({
          openapi: '3.0.3',
          info: { title: 'Generator throws', version: '1.0.0' },
          paths: {
            '/good': { get: toOperation('good') },
            '/throws': { get: toOperation('throws') }
          }
        })
      },
      generator: FIXTURE_OPERATION_GENERATOR
    })
    try {
      const { code, stdout } = await runGenerateCommand(fixtureRoot, schemaPath, ['--json'])
      const { files, errors, parseIssues } = toGeneratedResult(stdout)

      assertEquals(code, 1)
      assertEquals(files, [])
      // The first two frames are the trace id and the span id.
      assertEquals(errors.map(path => path.slice(2)), [
        ['generate', '@fake/gen-minimal', '/throws', 'get', 'variant', 'main']
      ])
      assertEquals(parseIssues.map(({ type }) => type), ['RUN_FAILED'])
      assertStringIncludes(parseIssues[0].message, 'this generator cannot write the operation')
      assertStringIncludes(parseIssues[0].message, '/throws:get')
    } finally {
      await teardown(fixtureRoot)
    }
  }
})

const ERROR_PAGE = '<html><body><h1>404 Not Found</h1></body></html>'

/** Runs `generate` on the fixture project against a URL that `respond` answers. */
const runGenerateAgainstServer = async (
  uniqueSuffix: string,
  respond: () => Response,
  extraArgs: string[] = ['--json']
): Promise<CliOutput & { url: string }> => {
  const { fixtureRoot } = await setup(uniqueSuffix)
  const server = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen: () => {} }, respond)
  try {
    const url = `http://127.0.0.1:${server.addr.port}/openapi.json`
    return { url, ...(await runGenerateCommand(fixtureRoot, url, extraArgs)) }
  } finally {
    await server.shutdown()
    await teardown(fixtureRoot)
  }
}

/** A line of a printed stack trace, such as `    at toV3Document (…)`. */
const STACK_LINE = /^\s+at /m

const failedResult = v.object({
  type: v.literal('failed'),
  projectName: v.string(),
  stage: v.string(),
  reason: v.string()
})

/**
 * The one object that `generate --json` prints on stdout when it cannot read
 * the schema. An agent parses stdout, so a failure has JSON there too.
 */
const toFailedResult = (stdout: string) => v.parse(failedResult, JSON.parse(stdout))

Deno.test({
  name: 'CLI smoke - generate --json with a schema URL that answers 404 fails with the URL and the status',
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const { url, code, stdout, stderr } = await runGenerateAgainstServer(
      'url-404',
      () => new Response(ERROR_PAGE, { status: 404, headers: { 'content-type': 'text/html' } })
    )

    assertEquals(code, 1)
    assertStringIncludes(stderr, `could not fetch the schema from ${url}: 404 Not Found`)
    assertEquals(STACK_LINE.test(stderr), false, stderr)
    assertEquals(toFailedResult(stdout), {
      type: 'failed',
      projectName: 'cli-smoke',
      stage: 'schema',
      reason: `could not fetch the schema from ${url}: 404 Not Found`
    })
  }
})

Deno.test({
  name: 'CLI smoke - generate --json with a schema URL that answers 200 with HTML fails with the URL',
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const { url, code, stdout, stderr } = await runGenerateAgainstServer(
      'url-html',
      () => new Response(ERROR_PAGE, { headers: { 'content-type': 'text/html' } })
    )

    assertEquals(code, 1)
    assertStringIncludes(stderr, `the answer from ${url} is not a schema`)
    assertEquals(STACK_LINE.test(stderr), false, stderr)
    assertStringIncludes(toFailedResult(stdout).reason, `the answer from ${url} is not a schema`)
  }
})

Deno.test({
  name: 'CLI smoke - generate --debug with a schema URL that answers 404 fails with the URL and the status',
  sanitizeResources: false,
  sanitizeOps: false,
  fn: async () => {
    const { url, code, stderr } = await runGenerateAgainstServer(
      'url-404-debug',
      () => new Response(ERROR_PAGE, { status: 404, headers: { 'content-type': 'text/html' } }),
      ['--debug', '--auto']
    )

    assertEquals(code, 1)
    assertStringIncludes(stderr, `could not fetch the schema from ${url}: 404 Not Found`)
    assertEquals(STACK_LINE.test(stderr), false, stderr)
  }
})
