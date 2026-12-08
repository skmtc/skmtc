/**
 * The enrichment defaults (spec §4.1): `toEnrichmentDefaults` gives the
 * settings a document gives, with Fern's `x-fern-*` and Cloudflare's
 * `x-sensitive` keys mapped as `forge normalize` maps them. `skmtc describe`
 * reports them. Generation reads the same keys itself.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { defaults, run } from './run.ts'
import { toDocumentObject } from './support.ts'

const ok = { '200': { description: 'OK' } }
const accountId = { name: 'account_id', in: 'path', required: true, schema: { type: 'string' } }
const buckets = '/accounts/{account_id}/r2/buckets'
const bucket = '/accounts/{account_id}/r2/buckets/{bucket_name}'

const fernDocument = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Fern fixture', version: '1' },
  paths: {
    [buckets]: {
      get: {
        'x-fern-sdk-group-name': 'r2.buckets',
        'x-fern-sdk-method-name': 'list',
        'x-fern-availability': 'beta',
        summary: 'List buckets',
        parameters: [accountId],
        responses: ok,
      },
      post: {
        // Fern's array form; Forge writes it as `r2.buckets`.
        'x-fern-sdk-group-name': ['r2', 'buckets'],
        'x-fern-sdk-method-name': 'create',
        'x-forge-method-name': 'make',
        summary: 'Create a bucket',
        parameters: [accountId],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  jurisdiction: { type: 'string', 'x-fern-property-name': 'region' },
                  secret: { type: 'string', 'x-sensitive': true },
                },
              },
            },
          },
        },
        responses: ok,
      },
    },
    [bucket]: {
      delete: {
        'x-fern-sdk-group-name': 'r2.buckets',
        'x-fern-sdk-method-name': 'delete',
        summary: 'Delete a bucket',
        parameters: [
          accountId,
          {
            name: 'bucket_name',
            in: 'path',
            required: true,
            schema: { type: 'string' },
            'x-fern-parameter-name': 'bucket',
          },
          { name: 'cf-token', in: 'header', schema: { type: 'string', 'x-sensitive': true } },
        ],
        responses: ok,
      },
      get: {
        'x-fern-ignore': true,
        'x-fern-sdk-group-name': 'r2.buckets',
        'x-fern-sdk-method-name': 'get',
        summary: 'Get a bucket',
        parameters: [accountId],
        responses: ok,
      },
    },
    '/plain': { get: { summary: 'No settings', responses: ok } },
  },
}, 'fernDocument')

/** The enrichment defaults as JSON carries them: settings with no value are gone. */
const enrichmentDefaults = JSON.parse(JSON.stringify(defaults({ document: fernDocument })))

Deno.test('a vendor key fills a setting, and the native x-forge-* key wins over it, as in forge normalize', () => {
  assertEquals(enrichmentDefaults[buckets].get.main, { group: 'r2.buckets', name: 'list', availability: 'beta' })
  assertEquals(enrichmentDefaults[buckets].post.main, {
    group: 'r2.buckets',
    // The trap: x-fern-sdk-method-name says `create`, but the native key is present.
    name: 'make',
    properties: { jurisdiction: { name: 'region' }, secret: { sensitive: true } },
  })
  assertEquals(enrichmentDefaults[bucket].delete.main, {
    group: 'r2.buckets',
    name: 'delete',
    parameters: { bucket_name: { name: 'bucket' }, 'cf-token': { sensitive: true } },
  })
  // An operation the document gives no settings has no enrichment defaults.
  assertEquals(enrichmentDefaults['/plain'], undefined)
})

Deno.test('x-fern-ignore is not read: the operation keeps its enrichment defaults and its command', () => {
  // The trap: Forge maps x-fern-ignore to x-forge-skip, but there is no
  // document-level skip. The consumer chooses with skmtc.config.json include or skip.
  assertEquals(enrichmentDefaults[bucket].get.main, { group: 'r2.buckets', name: 'get' })
  assertEquals(
    run({ document: fernDocument, enrichments: enrichmentDefaults }).artifacts['src/cli/r2/buckets/get.generated.ts'] !== undefined,
    true,
  )
})

Deno.test('the enrichment defaults, written into skmtc.config.json, give the commands the document names', () => {
  const generated = run({ document: fernDocument, enrichments: enrichmentDefaults })

  assertEquals(
    Object.keys(generated.artifacts).filter((path) => path.startsWith('src/cli/r2/')).toSorted(),
    [
      'src/cli/r2/buckets/delete.generated.ts',
      'src/cli/r2/buckets/get.generated.ts',
      'src/cli/r2/buckets/index.generated.ts',
      'src/cli/r2/buckets/list.generated.ts',
      'src/cli/r2/buckets/make.generated.ts',
      'src/cli/r2/index.generated.ts',
    ],
  )
  assertStringIncludes(generated.artifacts['src/cli/r2/buckets/delete.generated.ts'], `headers: {'cf-token': args['cf-token']}}), ["cf-token"]))`)
  assertStringIncludes(generated.artifacts['src/cli/r2/buckets/delete.generated.ts'], `'<bucket>'`)
  assertStringIncludes(generated.artifacts['src/cli/r2/buckets/make.generated.ts'], `'--region <value>'`)

})

Deno.test('generation reads the vendor keys itself: the CLI is the same with and without the enrichment defaults', () => {
  assertEquals(run({ document: fernDocument }).artifacts, run({ document: fernDocument, enrichments: enrichmentDefaults }).artifacts)
})

Deno.test('an enrichment wins over a vendor key, setting by setting (spec R0)', () => {
  const { artifacts } = run({
    document: fernDocument,
    enrichments: {
      [buckets]: { get: { main: { name: 'all' } } },
      [bucket]: { delete: { main: { parameters: { bucket_name: { name: 'target' } } } } },
    },
  })

  // The name is the enrichment's. The group is still Fern's.
  assertStringIncludes(artifacts['src/cli/r2/buckets/all.generated.ts'], '[beta]')
  assertEquals(artifacts['src/cli/r2/buckets/list.generated.ts'], undefined)
  assertStringIncludes(artifacts['src/cli/r2/buckets/delete.generated.ts'], `'<target>'`)
  // What the enrichment does not set stays the document's.
  assertStringIncludes(artifacts['src/cli/r2/buckets/delete.generated.ts'], `headers: {'cf-token': args['cf-token']}}), ["cf-token"]))`)
})

Deno.test('the enrichment defaults are keyed as skmtc.config.json enrichments are: path, method, then the main variant', () => {
  assertEquals(Object.keys(enrichmentDefaults).toSorted(), [buckets, bucket].toSorted())
  assertEquals(Object.keys(enrichmentDefaults[bucket]).toSorted(), ['delete', 'get'])
})
