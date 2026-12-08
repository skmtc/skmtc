/**
 * Flag names split as cf's generator splits them: a wire name only where a
 * lower-case letter meets a capital (its `kebab` in
 * `packages/cli/generator/plugin/js.ts`), a rename as Forge's `Name` splits
 * it, as cf's command names do.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { run } from './run.ts'
import { assertNoResultErrors, toDocumentObject } from './support.ts'

const document = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Images', version: '1' },
  paths: {
    '/images': {
      post: {
        summary: 'Upload an image',
        parameters: [{ name: 'zoneID', in: 'query', schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  requireSignedURLs: { type: 'boolean' },
                  ipv4Cidr: { type: 'string' },
                  httpConfig: { type: 'object', properties: { maxURLLength: { type: 'integer' } } },
                  signed: { type: 'string', 'x-forge-property-name': 'signedURLs' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
  },
}, 'flag names document')

const { artifacts, manifest } = run({ document })
const upload = artifacts['src/cli/images/create.generated.ts']

Deno.test('a flag from a wire name keeps a run of capitals whole, and a digit with the next word, as cf does', () => {
  assertNoResultErrors(manifest)

  assertStringIncludes(upload, `'--require-signed-urls'`)
  assertStringIncludes(upload, `'--ipv4cidr <value>'`)
  assertStringIncludes(upload, `'--http-config-max-urllength <value>'`)
  assertStringIncludes(upload, `'--zone-id <value>'`)
  // The trap: Forge's rule split `URLs` into `ur` and `ls`.
  assertEquals(upload.includes('--require-signed-ur-ls'), false)
})

Deno.test('a flag from a rename splits as Forge names it, as cf does', () => {
  assertStringIncludes(upload, `'--signed-ur-ls <value>'`)
})
