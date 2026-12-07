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

Deno.test('empty aliases make no command, as in Forge', () => {
  const { artifacts } = run({ document: aliasedDocument([]) })

  assertEquals(commandFiles(artifacts), [])
})

Deno.test("the seed lists the aliases, and the enrichment's aliases win over the document's", () => {
  const document = aliasedDocument(pauseAndTerminate)
  // As JSON carries it: settings with no value are gone.
  const seed = JSON.parse(JSON.stringify(defaults({ document })))

  assertEquals(seed['/a/{id}/status'].patch.main.aliases, [
    { group: 'a', name: 'pause', hidden: true },
    { group: 'a', name: 'terminate', confirm: 'Sure?' },
  ])

  const { artifacts } = run({
    document,
    enrichments: { '/a/{id}/status': { patch: { main: { aliases: [{ group: 'a', name: 'stop' }] } } } },
  })

  assertEquals(commandFiles(artifacts), ['src/cli/a/stop.generated.ts'])
})
