import { assertEquals } from '@std/assert'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import type { OpenAPIV3 } from 'openapi-types'
import { TopHeader, TagHeader, Catalog, type ContentsEntry } from '../../src/snippets/DocsContents.ts'
import { mdDocsEntry } from '../../src/mod.ts'
import { mdTypesEntry } from '@skmtc/gen-md-types'
import { toGenerateContext } from '../helpers/toGenerateContext.ts'
import { Present, nothing } from '@skmtc/core/Nothing'

const entry = (over: Partial<ContentsEntry>): ContentsEntry => ({
  tags: ['pets'],
  tagFolder: 'pets',
  file: 'pets-GET.md',
  link: 'pets/pets-GET.md',
  title: 'List pets',
  method: 'GET',
  path: '/pets',
  operationId: undefined,
  ...over
})

const toOperation = (summary: string, tags: string[] | undefined): OpenAPIV3.OperationObject => ({
  summary,
  ...(tags === undefined ? {} : { tags }),
  responses: { '204': { description: 'Done' } }
})

const run = (paths: OpenAPIV3.PathsObject) =>
  toArtifacts({
    traceId: 'gen-md-docs-contents',
    spanId: 'contents',
    startAt: Date.now(),
    document: {
      type: 'oas',
      value: { openapi: '3.0.0', info: { title: 'Pet API', version: '1.0.0' }, paths }
    },
    settings: { basePath: './src', generatedSuffix: '' },
    stackTrail: new StackTrail([]),
    silent: true,
    toGeneratorConfigMap: () => ({
      // @ts-expect-error - factory-emitted transform is monomorphic over Acc
      '@skmtc/gen-md-docs': mdDocsEntry,
      // @ts-expect-error - factory-emitted transform is monomorphic over Acc
      '@skmtc/gen-md-types': mdTypesEntry
    })
  }).artifacts

Deno.test('TopContents - lists tags in order with operation counts, and untagged operations under Other', () => {
  // Operations arrive out of tag order: the directory sorts the tags.
  const artifacts = run({
    '/store': { get: toOperation('Inventory', ['store']) },
    '/pets': { get: toOperation('List pets', ['pets']), post: toOperation('Create pet', ['pets']) },
    '/health': { get: toOperation('Health', undefined) }
  })

  assertEquals(
    artifacts['src/docs/index.md'],
    [
      '# Pet API',
      '> Version 1.0.0.',
      '## Operations',
      '> Reference for 4 operations, grouped by tag.',
      '- [pets](pets/index.md) — 2 operations\n- [store](store/index.md) — 1 operation',
      '## Other',
      '- [Health](health-GET.md) — `GET` `/health`'
    ].join('\n\n')
  )
  assertEquals(
    artifacts['src/docs/pets/index.md'],
    [
      '# pets',
      '- [List pets](pets-GET.md) — `GET` `/pets`\n- [Create pet](pets-POST.md) — `POST` `/pets`'
    ].join('\n\n')
  )
})

Deno.test('TopHeader - renders version, description, servers and external docs', () => {
  const top = new TopHeader({
    context: toGenerateContext(),
    title: 'Pet API',
    version: '2.0.0',
    description: new Present('A store for pets.'),
    servers: [{ url: 'https://api.pets.example.com', description: new Present('Production') }],
    externalDocs: { url: 'https://docs.pets.example.com', description: new Present('Full docs') },
    securitySchemes: undefined
  })

  assertEquals(
    top.toString(),
    [
      '# Pet API',
      '> Version 2.0.0.',
      'A store for pets.',
      '**See also:** [Full docs](https://docs.pets.example.com)',
      '## Servers\n\n- `https://api.pets.example.com` — Production'
    ].join('\n\n')
  )
})

Deno.test('TagHeader - renders the tag and its description', () => {
  const tag = new TagHeader({
    context: toGenerateContext(),
    tag: 'pets',
    description: new Present('Everything about pets.'),
    externalDocs: undefined
  })

  assertEquals(tag.toString(), ['# pets', 'Everything about pets.'].join('\n\n'))
})

Deno.test('Catalog - renders servers and a structured record per operation', () => {
  const catalog = new Catalog({
    context: toGenerateContext(),
    title: 'Pet API',
    servers: [{ url: 'https://api.pets.example.com', description: nothing }]
  })

  catalog.add(entry({ operationId: 'listPets' }))

  assertEquals(
    catalog.toString(),
    JSON.stringify(
      {
        title: 'Pet API',
        servers: ['https://api.pets.example.com'],
        operations: [
          {
            operationId: 'listPets',
            method: 'GET',
            path: '/pets',
            tags: ['pets'],
            summary: 'List pets',
            file: 'pets/pets-GET.md'
          }
        ]
      },
      null,
      2
    )
  )
})

Deno.test('TagContents - two tags that share a folder share one page, named by the first', () => {
  // `Pets` and `pets` both kebab-case to `pets`: one folder, so one page.
  const artifacts = run({
    '/a': { get: toOperation('A', ['Pets']) },
    '/b': { get: toOperation('B', ['pets']) }
  })

  assertEquals(
    artifacts['src/docs/pets/index.md'],
    ['# Pets', '- [A](a-GET.md) — `GET` `/a`\n- [B](b-GET.md) — `GET` `/b`'].join('\n\n')
  )
  assertEquals(
    artifacts['src/docs/index.md'],
    [
      '# Pet API',
      '> Version 1.0.0.',
      '## Operations',
      '> Reference for 2 operations, grouped by tag.',
      '- [Pets](pets/index.md) — 2 operations'
    ].join('\n\n')
  )
})
