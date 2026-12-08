/**
 * End to end: a raw body that is also a multipart form (spec R19a), as cf's
 * `kv keys put`: `--body` alone sends the bytes, and with `--metadata` the
 * CLI sends a form with `value` and `metadata`. Needs to spawn `deno`:
 * `deno task test:e2e`.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { join } from '@std/path'
import { run } from '../run.ts'
import { assertNoResultErrors, toDocumentObject } from '../support.ts'
import { writeProject } from './project.ts'

const partsDocument = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Parts API', version: '1.0.0' },
  servers: [{ url: 'https://api.example.com' }],
  paths: {
    '/values/{key_name}': {
      put: {
        'x-forge-group-name': 'values',
        'x-forge-method-name': 'put',
        parameters: [{ name: 'key_name', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/octet-stream': { schema: { $ref: '#/components/schemas/Value' } },
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: {
                  metadata: { description: 'Any JSON data.' },
                  value: { $ref: '#/components/schemas/Value' },
                },
                required: ['value'],
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    // As Cloudflare's Workers script upload: a form, or the script as text (spec R20).
    '/scripts/{script_name}': {
      put: {
        'x-forge-group-name': 'scripts',
        'x-forge-method-name': 'put',
        parameters: [{ name: 'script_name', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': { schema: { type: 'object', properties: { metadata: { type: 'string' } } } },
            'text/javascript': { schema: { type: 'string' } },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
  },
  components: { schemas: { Value: { type: 'string', format: 'binary' } } },
}, 'partsDocument')

const generated = run({ document: partsDocument })
const { deno, cli, project } = await writeProject(generated.artifacts, 'gen-cli-parts-')

await Deno.writeTextFile(join(project, 'value.txt'), 'hello')

Deno.test('the CLI with a raw or multipart body type-checks', async () => {
  assertNoResultErrors(generated.manifest)

  const check = await deno(['check', '--quiet', 'bin.ts'])

  assertEquals(check.stderr, '')
  assertEquals(check.code, 0)
})

Deno.test('the other parts of the form are options, and help says what --body is then (spec R19a)', async () => {
  const help = await cli(['values', 'put', '--help'])

  assertStringIncludes(help.stdout, '--metadata <value>')
  // Commander wraps the help, so the words are compared without the line breaks.
  assertStringIncludes(
    help.stdout.replace(/\s+/g, ' '),
    'With --metadata, it is the value part of a multipart form.',
  )
  // The trap: the payload part is --body, not an option of its own.
  assertEquals(help.stdout.includes('--value '), false)
})

Deno.test('--body alone sends the raw bytes; with a part option it sends the form', async () => {
  const raw = await cli(['values', 'put', 'k1', '--body', '@value.txt', '--dry-run'])

  assertEquals(raw.code, 0, raw.stderr)
  assertEquals(JSON.parse(raw.stdout).headers['content-type'], 'application/octet-stream')

  const form = await cli(['values', 'put', 'k1', '--body', '@value.txt', '--metadata', '{"a":1}', '--dry-run'])

  assertEquals(form.code, 0, form.stderr)
  assertEquals(JSON.parse(form.stdout).body, { value: '@value.txt', metadata: { a: 1 } })
  assertEquals(JSON.parse(form.stdout).headers['content-type'], undefined)
})

Deno.test('a raw media type next to the default one: --content-type sends --body as it is (spec R20)', async () => {
  const form = await cli(['scripts', 'put', 's1', '--metadata', 'm', '--dry-run'])

  assertEquals(form.code, 0, form.stderr)
  assertEquals(JSON.parse(form.stdout).body, { metadata: 'm' })

  const raw = await cli(
    ['scripts', 'put', 's1', '--content-type', 'text/javascript', '--body', '@value.txt', '--dry-run'],
  )

  assertEquals(raw.code, 0, raw.stderr)
  assertEquals(JSON.parse(raw.stdout).headers['content-type'], 'text/javascript')
  // The trap: read as JSON, `hello` is not valid, and the command would stop.
  assertEquals(JSON.parse(raw.stdout).body, '<5 bytes>')
})
