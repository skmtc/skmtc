import { mockParseContext } from '@/test/mockParseContext.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toDocumentFieldsV3 } from './toDocumentFieldsV3.ts'
import { assertEquals } from '@std/assert/equals'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { fillers } from '@/testing/mod.ts'
Deno.test('toDocumentFieldsV3 - basic document fields', () => {
  const documentObject: OpenAPIV3.Document = {
    openapi: '3.0.0',
    info: { title: 'Test API', version: '1.0.0' },
    paths: {}
  }
  const stackTrail = new StackTrail(['TEST'])
  const documentFields = toDocumentFieldsV3({
    stackTrail,
    documentObject,
    context: mockParseContext
  })

  assertEquals(documentFields.openapi, '3.0.0')
  assertEquals(documentFields.info, new OasInfo({ ...fillers.OasInfo, title: 'Test API', version: '1.0.0' }))
  assertEquals(documentFields.operations, [])
})

Deno.test('toDocumentFieldsV3 - flattens webhooks into OasWebhook[]', () => {
  const documentObject: OpenAPIV3.Document & {
    webhooks?: Record<string, OpenAPIV3.PathItemObject>
  } = {
    openapi: '3.1.0',
    info: { title: 'Test API', version: '1.0.0' },
    paths: {},
    webhooks: {
      newPet: { post: { responses: { '200': { description: 'ok' } } } }
    }
  }
  const stackTrail = new StackTrail(['TEST'])
  const documentFields = toDocumentFieldsV3({
    stackTrail,
    documentObject,
    context: mockParseContext
  })

  const webhooks = documentFields.webhooks ?? []
  assertEquals(documentFields.operations, [])
  assertEquals(webhooks.length, 1)
  assertEquals(webhooks[0].name, 'newPet')
  assertEquals(webhooks[0].method, 'post')
  assertEquals(webhooks[0].oasType, 'webhook')
})

Deno.test('toDocumentFieldsV3 - operations and webhooks stay separate; webhooks never leak into operations', () => {
  const documentObject: OpenAPIV3.Document & {
    webhooks?: Record<string, OpenAPIV3.PathItemObject>
  } = {
    openapi: '3.1.0',
    info: { title: 'Test API', version: '1.0.0' },
    paths: {
      '/pets': { get: { responses: { '200': { description: 'ok' } } } }
    },
    webhooks: {
      newPet: { post: { responses: { '200': { description: 'ok' } } } }
    }
  }
  const stackTrail = new StackTrail(['TEST'])
  const documentFields = toDocumentFieldsV3({
    stackTrail,
    documentObject,
    context: mockParseContext
  })
  const webhooks = documentFields.webhooks ?? []

  // operations holds only the path operation
  assertEquals(documentFields.operations.length, 1)
  assertEquals(documentFields.operations[0].path, '/pets')
  assertEquals(documentFields.operations[0].method, 'get')
  assertEquals(documentFields.operations[0].oasType, 'operation')

  // webhooks holds only the webhook — and no webhook leaks into operations
  // (the inverted-semantics safety net: client/SDK generators iterate
  // `operations` and must never receive a webhook subject)
  assertEquals(webhooks.length, 1)
  assertEquals(webhooks[0].name, 'newPet')
  assertEquals(webhooks[0].oasType, 'webhook')
  assertEquals(
    documentFields.operations.every(op => op.oasType === 'operation'),
    true,
    'no webhook leaked into operations'
  )
})

Deno.test('toDocumentFieldsV3 - a webhooks-only document with no `paths` parses with one MISSING_PATHS warning', () => {
  // OpenAPI 3.0 requires `paths`, but a webhook sliced out of a 3.0 document
  // that carries webhooks has none. It reads as no operations, keeps its
  // webhook and logs one warning at `paths`.
  const context = new ParseContext({
    input: { type: 'oas', value: { openapi: '3.0.3', info: { title: 't', version: '0' }, paths: {} } },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  const documentFields = toDocumentFieldsV3({
    stackTrail: new StackTrail([]),
    documentObject: {
      openapi: '3.0.3',
      info: { title: 'Test API', version: '1.0.0' },
      webhooks: {
        newPet: { post: { responses: { '200': { description: 'ok' } } } }
      }
    },
    context
  })

  const webhooks = documentFields.webhooks ?? []
  assertEquals(documentFields.operations, [])
  assertEquals(webhooks.length, 1)
  assertEquals(webhooks[0].name, 'newPet')
  assertEquals(
    context.issues.map(({ type, level, location }) => ({ type, level, location })),
    [{ type: 'MISSING_PATHS', level: 'warning', location: 'paths' }]
  )
})
