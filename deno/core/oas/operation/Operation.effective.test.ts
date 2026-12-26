import { nothing } from '@/dsl/Nothing.ts'
import { assert, assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasDocument } from '@/oas/document/Document.ts'
import { fillers } from '@/testing/mod.ts'

const responses = { '200': { description: 'ok' } }

const securitySchemes = {
  rootKey: { type: 'apiKey', in: 'header', name: 'X-Root' },
  operationKey: { type: 'apiKey', in: 'header', name: 'X-Operation' }
}

const toDocument = (openapi: string, fields: Record<string, unknown>): OpenAPIV3.Document =>
  JSON.parse(JSON.stringify({ openapi, info: { title: 't', version: '0' }, ...fields }))

const parse = (document: OpenAPIV3.Document): OasDocument => {
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  const result = context.parse(new StackTrail(['TEST']))
  assert(result.type === 'oas')

  return result.value
}

const toOperation = (document: OasDocument, path: string): OasOperation => {
  const operation = document.operations.find(operation => operation.path === path)
  assert(operation, `no operation at ${path}`)

  return operation
}

const toSchemeNames = (operation: OasOperation) =>
  operation.toEffectiveSecurity().map(({ requirement }) => Object.keys(requirement))

const toUrls = (operation: OasOperation) => operation.toEffectiveServers().map(({ url }) => url)

// Each version has its own parser, and each one must hand the document to
// the operations it builds. Without it, an operation can not inherit.
for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  const document = parse(
    toDocument(openapi, {
      servers: [{ url: 'https://root.example' }],
      security: [{ rootKey: [] }],
      components: { securitySchemes },
      paths: {
        '/inherits': { get: { responses } },
        '/own': {
          get: {
            security: [{ operationKey: [] }],
            servers: [{ url: 'https://operation.example' }],
            responses
          }
        },
        '/public': { get: { security: [], responses } },
        '/path-servers': { servers: [{ url: 'https://path.example' }], get: { responses } }
      }
    })
  )

  Deno.test(`${openapi} an operation with no security or servers of its own gets the root's`, () => {
    const operation = toOperation(document, '/inherits')

    assertEquals(operation.security, nothing)
    assertEquals(toSchemeNames(operation), [['rootKey']])
    assertEquals(toUrls(operation), ['https://root.example'])
  })

  Deno.test(`${openapi} an operation's own security and servers replace the root's`, () => {
    const operation = toOperation(document, '/own')

    assertEquals(toSchemeNames(operation), [['operationKey']])
    assertEquals(toUrls(operation), ['https://operation.example'])
  })

  Deno.test(`${openapi} security: [] on an operation means no security, not the root's`, () => {
    // `??` keeps `[]`: an empty array is the operation's own value. A test
    // for length would read it as missing and return the root's security.
    assertEquals(toSchemeNames(toOperation(document, '/public')), [])
  })

  Deno.test(`${openapi} the path item's servers replace the root's`, () => {
    assertEquals(toUrls(toOperation(document, '/path-servers')), ['https://path.example'])
  })

  Deno.test(`${openapi} a document with no root security or servers gives empty arrays`, () => {
    const bare = parse(toDocument(openapi, { paths: { '/bare': { get: { responses } } } }))
    const operation = toOperation(bare, '/bare')

    assertEquals(operation.toEffectiveSecurity(), [])
    assertEquals(operation.toEffectiveServers(), [])
  })
}

Deno.test('an operation built without its document has nothing to inherit', () => {
  const operation = new OasOperation({
    ...fillers.OasOperation,
    pathItem: undefined,
    path: '/standalone',
    method: 'get',
    responses: {}
  })

  assertEquals(operation.toEffectiveSecurity(), [])
  assertEquals(operation.toEffectiveServers(), [])
})
