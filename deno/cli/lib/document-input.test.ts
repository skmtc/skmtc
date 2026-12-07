import { assertEquals, assertObjectMatch, assertRejects } from '@std/assert'
import { toDocumentInput } from '@/lib/document-input.ts'

Deno.test('toDocumentInput - OAS 3.0 JSON passes through as an oas document', async () => {
  const result = await toDocumentInput(
    JSON.stringify({
      openapi: '3.0.0',
      info: { title: 'Modern API', version: '1.0.0' },
      paths: {}
    }),
    'json'
  )

  assertEquals(result.type, 'oas')
  if (result.type !== 'oas') throw new Error('expected oas document')
  assertEquals(result.value.openapi, '3.0.0')
  assertEquals(result.value.info.title, 'Modern API')
})

Deno.test('toDocumentInput - Swagger 2.0 JSON is converted to OpenAPI 3.0 host-side', async () => {
  // describe/generate run @skmtc/convert on the host so the worker only
  // ever sees OAS 3.x. This locks in that a Swagger 2.0 source is
  // upgraded before it crosses the boundary, not left for the worker.
  const result = await toDocumentInput(
    JSON.stringify({
      swagger: '2.0',
      info: { title: 'Legacy API', version: '1.0.0' },
      paths: {}
    }),
    'json'
  )

  assertEquals(result.type, 'oas')
  if (result.type !== 'oas') throw new Error('expected oas document')
  assertEquals(result.value.openapi, '3.0.0')
  assertEquals(result.value.info.title, 'Legacy API')
  // The swagger discriminant is gone after the upgrade.
  assertEquals('swagger' in result.value, false)
})

Deno.test('toDocumentInput - YAML OAS is parsed into an oas document', async () => {
  const result = await toDocumentInput(
    ['openapi: 3.0.0', 'info:', '  title: Yaml API', '  version: 1.0.0', 'paths: {}'].join('\n'),
    'yaml'
  )

  assertEquals(result.type, 'oas')
  if (result.type !== 'oas') throw new Error('expected oas document')
  assertEquals(result.value.openapi, '3.0.0')
  assertObjectMatch(result.value.info, { title: 'Yaml API', version: '1.0.0' })
})

Deno.test('toDocumentInput - reads YAML as YAML 1.2, and refuses a document with no version field', async () => {
  const result = await toDocumentInput(
    'openapi: 3.0.3\ninfo:\n  title: T\n  version: 2024-01-15\npaths: {}\n',
    'yaml'
  )

  // A date with no quotes is a string.
  assertEquals(result.value.info.version, '2024-01-15')

  const error = await assertRejects(() => toDocumentInput('info:\n  title: T\n', 'yaml'), Error)

  assertEquals(error.message, 'The document is not an OpenAPI document: it has no `openapi` and no `swagger` field')
})
