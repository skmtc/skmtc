/**
 * End to end: a body property made positional by `x-forge-params` (spec
 * R17d), as cf's `ai-search search <instance-id> [query]` and `registrar
 * registrations check <domains...>`. Needs to spawn `deno`: `deno task test:e2e`.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import { run } from '../run.ts'
import { assertNoResultErrors, toDocumentObject } from '../support.ts'
import { writeProject } from './project.ts'

const ok: OpenAPIV3.ResponsesObject = { '200': { description: 'OK' } }

const jsonBody = (properties: Record<string, OpenAPIV3.SchemaObject>, required: string[]) => ({
  content: { 'application/json': { schema: { type: 'object' as const, properties, required } } },
})

const positionalDocument = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Positional API', version: '1.0.0' },
  servers: [{ url: 'https://api.example.com' }],
  paths: {
    '/instances/{id}/search': {
      post: {
        'x-forge-params': { query: { positional: true, description: 'The text to search for.' } },
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: jsonBody({ query: { type: 'string' }, limit: { type: 'integer' } }, []),
        responses: ok,
      },
    },
    '/domains/check': {
      post: {
        'x-forge-group-name': 'domains',
        'x-forge-method-name': 'check',
        'x-forge-params': { domains: { positional: true } },
        requestBody: jsonBody({ domains: { type: 'array', items: { type: 'string' } } }, ['domains']),
        responses: ok,
      },
    },
  },
}, 'positionalDocument')

const generated = run({ document: positionalDocument })
const { deno, cli } = await writeProject(generated.artifacts, 'gen-cli-positional-')

Deno.test('the CLI with body positionals type-checks', async () => {
  assertNoResultErrors(generated.manifest)

  const check = await deno(['check', '--quiet', 'bin.ts'])

  assertEquals(check.stderr, '')
  assertEquals(check.code, 0)
})

Deno.test('a body positional comes after the path positional, and a list one takes the rest (spec R17d)', async () => {
  const search = await cli(['instances', 'search', '--help'])

  assertStringIncludes(search.stdout, 'search [options] <id> [query]')
  assertStringIncludes(search.stdout, 'The text to search for.')
  // The trap: the positional must not also be an option.
  assertEquals(search.stdout.includes('--query'), false)

  const check = await cli(['domains', 'check', '--help'])

  assertStringIncludes(check.stdout, 'check [options] <domains...>')
})

Deno.test("a body positional's value goes in the body, beside the field options", async () => {
  const search = await cli(['instances', 'search', 'i1', 'cats', '--limit', '3', '--dry-run'])

  assertEquals(search.code, 0, search.stderr)
  assertEquals(JSON.parse(search.stdout).url, 'https://api.example.com/instances/i1/search')
  assertEquals(JSON.parse(search.stdout).body, { query: 'cats', limit: 3 })

  const check = await cli(['domains', 'check', 'a.com', 'b.net', '--dry-run'])

  assertEquals(check.code, 0, check.stderr)
  assertEquals(JSON.parse(check.stdout).body, { domains: ['a.com', 'b.net'] })
})
