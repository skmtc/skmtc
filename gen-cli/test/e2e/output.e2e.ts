/**
 * End to end: `--text` on a command whose output is binary (spec R33a), as
 * cf's. Needs to spawn `deno`: `deno task test:e2e`.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import { run } from '../run.ts'
import { assertNoResultErrors } from '../support.ts'
import { writeProject } from './project.ts'

const textQuery: OpenAPIV3.ParameterObject = { name: 'text', in: 'query', schema: { type: 'string' } }

const outputDocument: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: { title: 'Output API', version: '1.0.0' },
  paths: {
    '/receipts/{receipt_id}': {
      get: {
        summary: 'Get a receipt as a PDF',
        parameters: [{ name: 'receipt_id', in: 'path', required: true, schema: { type: 'string' } }, textQuery],
        responses: {
          '200': {
            description: 'The PDF',
            content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
          },
        },
      },
    },
    '/notes': {
      get: {
        summary: 'List notes',
        parameters: [textQuery],
        responses: { '200': { description: 'OK', content: { 'application/json': { schema: { type: 'object' } } } } },
      },
    },
  },
}

const generated = run({ document: outputDocument })
const { deno, cli } = await writeProject(generated.artifacts, 'gen-cli-output-')

// Bytes that are UTF-8 text, as cf's `--text` expects them.
const receipt = '%PDF-1.4 é'

const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen: () => {} }, (request) => {
  const url = new URL(request.url)

  return url.pathname === '/receipts/r1'
    ? new Response(new TextEncoder().encode(receipt), { headers: { 'content-type': 'application/pdf' } })
    : Response.json({ text: url.searchParams.get('text') })
})
const baseUrl = `http://127.0.0.1:${server.addr.port}`

/** The tests that use the mock API leave its listener open between them. */
const withServer = { sanitizeOps: false, sanitizeResources: false }

Deno.test('the CLI with --text type-checks', async () => {
  assertNoResultErrors(generated.manifest)

  const check = await deno(['check', '--quiet', 'bin.ts'])

  assertEquals(check.stderr, '')
  assertEquals(check.code, 0)
})

Deno.test('only a command with binary output has --text, and there a text parameter gets a suffix (spec R15)', async () => {
  const receiptHelp = await cli(['receipts', 'get', '--help'])

  assertStringIncludes(receiptHelp.stdout, '--text ')
  assertStringIncludes(receiptHelp.stdout, '--text-query <value>')

  // The trap: reserving `text` everywhere would rename this command's own parameter.
  const notesHelp = await cli(['notes', 'list', '--help'])

  assertStringIncludes(notesHelp.stdout, '--text <value>')
  assertEquals(notesHelp.stdout.includes('--text-query'), false)
})

Deno.test({
  ...withServer,
  name: 'a binary response is bytes on stdout, and UTF-8 text with --text',
  fn: async () => {
    const bytes = await cli(['receipts', 'get', 'r1', '--base-url', baseUrl])

    assertEquals(bytes.code, 0, bytes.stderr)
    assertEquals(bytes.stdout, receipt)

    const text = await cli(['receipts', 'get', 'r1', '--text', '--text-query', 'q', '--base-url', baseUrl])

    assertEquals(text.code, 0, text.stderr)
    assertEquals(text.stdout, receipt)
  },
})

Deno.test({
  ...withServer,
  name: 'on a command without binary output, --text is the parameter and is sent',
  fn: async () => {
    const notes = await cli(['notes', 'list', '--text', 'hello', '--base-url', baseUrl])

    assertEquals(notes.code, 0, notes.stderr)
    assertEquals(JSON.parse(notes.stdout), { text: 'hello' })
  },
})
