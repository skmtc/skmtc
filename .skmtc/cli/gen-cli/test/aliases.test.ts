import { assertEquals, assertStringIncludes } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import { defaults, run } from './run.ts'
import { assertNoResultErrors, toDocumentObject } from './support.ts'

/**
 * `PATCH /a/{id}/status`, whose own command would be `a status edit`, as in
 * Forge's alias tests, with `x-forge-aliases` from `aliases`.
 */
const aliasedDocument = (aliases: unknown): OpenAPIV3.Document =>
  toDocumentObject({
    openapi: '3.0.3',
    info: { title: 'Alias API', version: '1.0.0' },
    paths: {
      '/a/{id}/status': {
        patch: {
          'x-forge-group-name': ['a', 'status'],
          'x-forge-method-name': 'edit',
          'x-forge-availability': 'beta',
          'x-forge-aliases': aliases,
          summary: 'Edit status',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            content: {
              'application/json': { schema: { type: 'object', properties: { status: { type: 'string' } } } },
            },
          },
          responses: { '200': { description: 'OK' } },
        },
      },
    },
  }, 'aliasedDocument')

const pauseAndTerminate = [
  { 'x-forge-group-name': 'a', 'x-forge-method-name': 'pause', 'x-forge-hidden': true },
  // The vendor keys, as the Cloudflare document writes most aliases.
  { 'x-fern-sdk-group-name': 'a', 'x-fern-sdk-method-name': 'terminate', 'x-forge-require-confirmation': 'Sure?' },
  // As Forge: an entry without a name, and one that is not an object, are no command.
  { 'x-forge-group-name': 'a' },
  'restart',
]

const commandFiles = (artifacts: Record<string, string>): string[] =>
  Object.keys(artifacts).filter((path) => path.startsWith('src/cli/a/') && !path.endsWith('index.generated.ts'))
    .toSorted()

Deno.test("each alias is a command, and the operation's own command is not (spec R3a)", () => {
  const { artifacts, manifest } = run({ document: aliasedDocument(pauseAndTerminate) })

  assertNoResultErrors(manifest)
  assertEquals(commandFiles(artifacts), ['src/cli/a/pause.generated.ts', 'src/cli/a/terminate.generated.ts'])
})

Deno.test("an alias has its own settings and takes none of the operation's", () => {
  const { artifacts } = run({ document: aliasedDocument(pauseAndTerminate) })
  const pause = artifacts['src/cli/a/pause.generated.ts']
  const terminate = artifacts['src/cli/a/terminate.generated.ts']

  // The trap: the operation is beta, but an alias does not fall back to it.
  assertEquals(pause.includes('[beta]'), false)
  assertEquals(pause.includes('--force'), false)
  assertStringIncludes(terminate, "'-f, --force'")
  assertStringIncludes(terminate, '"confirm":"Sure?"')
  // Both send the same request.
  assertStringIncludes(pause, '"method":"PATCH","path":"/a/{id}/status"')
  assertStringIncludes(terminate, '"method":"PATCH","path":"/a/{id}/status"')
  // A hidden alias is still added to its group.
  assertStringIncludes(artifacts['src/cli/a/index.generated.ts'], 'aPauseCommand, { hidden: true }')
})

/**
 * As Cloudflare's `PATCH .../instances/{id}/status`: one body for four
 * commands, where each alias fixes `status` and hides what is not its own.
 */
const statusDocument = (extensions: Record<string, unknown>): OpenAPIV3.Document =>
  toDocumentObject({
    openapi: '3.0.3',
    info: { title: 'Alias API', version: '1.0.0' },
    paths: {
      '/a/{id}/status': {
        patch: {
          ...extensions,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['status'],
                  properties: {
                    status: { type: 'string', enum: ['pause', 'restart'] },
                    rollback: { type: 'boolean' },
                    from: { type: 'object', properties: { count: { type: 'integer' }, name: { type: 'string' } } },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'OK' } },
        },
      },
    },
  }, 'statusDocument')

const pauseAndRestart = {
  'x-forge-aliases': [
    {
      'x-forge-group-name': 'a',
      'x-forge-method-name': 'pause',
      'x-forge-params': {
        status: { default: 'pause', hidden: true },
        from: { hidden: true },
        id: { description: 'The instance.' },
      },
    },
    {
      'x-forge-group-name': 'a',
      'x-forge-method-name': 'restart',
      'x-forge-params': { status: { default: 'restart', hidden: true }, rollback: { hidden: true } },
    },
  ],
}

Deno.test('an alias sets and hides body properties with its own x-forge-params', () => {
  const { artifacts, manifest } = run({ document: statusDocument(pauseAndRestart) })
  const pause = artifacts['src/cli/a/pause.generated.ts']
  const restart = artifacts['src/cli/a/restart.generated.ts']

  assertNoResultErrors(manifest)
  // Each command sends its own status, and help does not list the option.
  assertStringIncludes(pause, `'--status <value>', "(required in the body)").choices(["pause","restart"]).default("pause").hideHelp()`)
  assertStringIncludes(restart, `.default("restart").hideHelp()`)
  // A hidden object hides each option inside it.
  assertStringIncludes(pause, `'--from-count <value>', "").argParser(parseInteger).hideHelp()`)
  assertStringIncludes(pause, `'--from-name <value>', "").hideHelp()`)
  assertStringIncludes(pause, `new Option('--rollback', ""))\n`)
  // The other alias hides other properties.
  assertStringIncludes(restart, `new Option('--rollback', "").hideHelp()`)
  assertStringIncludes(restart, `'--from-name <value>', ""))\n`)
  // An entry that names a parameter is still the parameter's.
  assertStringIncludes(pause, `new Argument('<id>', "The instance.")`)
})

Deno.test("the enrichment defaults keep an alias's body property overrides", () => {
  const enrichmentDefaults = JSON.parse(JSON.stringify(defaults({ document: statusDocument(pauseAndRestart) })))

  assertEquals(enrichmentDefaults['/a/{id}/status'].patch.main.aliases, [
    {
      group: 'a',
      name: 'pause',
      parameters: { id: { description: 'The instance.' } },
      properties: { status: { default: 'pause', hidden: true }, from: { hidden: true } },
    },
    {
      group: 'a',
      name: 'restart',
      properties: { status: { default: 'restart', hidden: true }, rollback: { hidden: true } },
    },
  ])
})

Deno.test("an operation's own x-forge-params entry for a body property is that property's override", () => {
  const { artifacts, manifest } = run({
    document: statusDocument({
      'x-forge-group-name': 'a',
      'x-forge-method-name': 'edit',
      'x-forge-params': {
        status: { description: 'What to do.', choices: ['pause'] },
        rollback: { hidden: true },
        // As cf reads it: no default, so nothing is sent for it.
        'from.count': { default: null },
      },
    }),
  })
  const edit = artifacts['src/cli/a/edit.generated.ts']

  assertNoResultErrors(manifest)
  assertStringIncludes(edit, `'--status <value>', "What to do. (required in the body)").choices(["pause"]))\n`)
  assertStringIncludes(edit, `new Option('--rollback', "").hideHelp()`)
  assertStringIncludes(edit, `'--from-count <value>', "").argParser(parseInteger))\n`)
})

Deno.test('empty aliases make no command, as in Forge', () => {
  const { artifacts } = run({ document: aliasedDocument([]) })

  assertEquals(commandFiles(artifacts), [])
})

Deno.test("the enrichment defaults list the aliases, and the enrichment's aliases win over the document's", () => {
  const document = aliasedDocument(pauseAndTerminate)
  // As JSON carries it: settings with no value are gone.
  const enrichmentDefaults = JSON.parse(JSON.stringify(defaults({ document })))

  assertEquals(enrichmentDefaults['/a/{id}/status'].patch.main.aliases, [
    { group: 'a', name: 'pause', hidden: true },
    { group: 'a', name: 'terminate', confirm: 'Sure?' },
  ])

  const { artifacts } = run({
    document,
    enrichments: { '/a/{id}/status': { patch: { main: { aliases: [{ group: 'a', name: 'stop' }] } } } },
  })

  assertEquals(commandFiles(artifacts), ['src/cli/a/stop.generated.ts'])
})
