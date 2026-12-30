/**
 * In a run with `onArtifact`, pass 1 keeps each operation without its path
 * item, parameters, request body and responses. The file plan and the steps
 * read operations built again. These tests check what pass 1 keeps, that an
 * operation's issues and the issues of the refs it holds are the same, and
 * that the plan reads the responses of a rebuilt operation, in OpenAPI 3.0,
 * 3.1 and 3.2.
 */
import { assert, assertEquals, assertNotEquals } from '@std/assert'
import * as log from '@std/log'
import type { OpenAPIV3 } from 'openapi-types'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import { Present } from '@/dsl/Nothing.ts'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { markPlannedParse } from '@/oas/document/documentSource.ts'
import { assertSameBothWays, run, toDocument, toIssues } from '@/test/dumpRun.ts'

const openapis = ['3.0.3', '3.1.0', '3.2.0']

const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (schema: unknown) => ({
  '200': { description: 'ok', content: { 'application/json': { schema } } }
})

// `/warned` has a property the parser warns about in a parameter and in a
// response. `/failing` has an inline parameter that fails. `/broken` reaches
// `Broken`, which fails. `/target` refers to `/warned`'s first parameter by
// its place.
const toIssuesDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 'Issues', version: '1' },
    paths: {
      '/warned': {
        parameters: [{ name: 'shared', in: 'query', schema: { type: 'string' } }],
        post: {
          parameters: [{ name: 'limit', in: 'query', unexpected: true, schema: { type: 'integer' } }],
          requestBody: { content: { 'application/json': { schema: { type: 'object' } } } },
          responses: {
            '200': { description: 'ok', unexpected: true, content: { 'application/json': { schema: schemaRef('Pet') } } }
          }
        }
      },
      '/failing': { get: { parameters: [{ name: 'bad', in: 'query', schema: { oneOf: [] } }], responses: json(schemaRef('Pet')) } },
      '/broken': { get: { responses: json(schemaRef('Broken')) } },
      '/target': {
        get: { parameters: [{ $ref: '#/paths/~1warned/post/parameters/0' }], responses: json(schemaRef('Pet')) }
      }
    },
    components: {
      schemas: {
        Pet: { type: 'object', properties: { name: { type: 'string' } } },
        Broken: { type: 'object', properties: { p: { oneOf: [] } } }
      }
    }
  })

/** Parses `document` as pass 1 of a run with `onArtifact` (`planned`) or of any other run. */
const toPassOne = (document: OpenAPIV3.Document, planned: boolean) => {
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  if (planned) {
    markPlannedParse(context)
  }

  const parsed = context.parse(new StackTrail(['TEST']))

  assert(parsed.type === 'oas')

  return { operations: parsed.value.operations, issues: context.issues }
}

/** What of an operation's body pass 1 kept. */
const toKept = ({ path, method, pathItem, parameters, requestBody, responses }: OasOperation) => ({
  place: `${method} ${path}`,
  pathItem: Present.is(pathItem),
  parameters: parameters.length > 0,
  requestBody: Present.is(requestBody),
  responses: Object.keys(responses)
})

// /a has 200, /b and /c have 201: `responses/200` is complete once /a has run.
const toResponsesDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 'Responses', version: '1' },
    paths: {
      '/a': { get: { responses: { '200': { description: 'ok' } } } },
      '/b': { get: { responses: { '201': { description: 'created' } } } },
      '/c': { get: { responses: { '201': { description: 'created' } } } }
    }
  })

for (const openapi of openapis) {
  Deno.test(`${openapi} in a planned run, pass 1 keeps each operation without its path item, parameters, request body and responses`, () => {
    const document = toIssuesDocument(openapi)
    const planned = toPassOne(document, true)
    const plain = toPassOne(document, false)

    assertEquals(planned.operations.map(toKept), [
      { place: 'post /warned', pathItem: false, parameters: false, requestBody: false, responses: [] },
      { place: 'get /target', pathItem: false, parameters: false, requestBody: false, responses: [] }
    ])
    assertEquals(plain.operations.map(toKept), [
      { place: 'post /warned', pathItem: true, parameters: true, requestBody: true, responses: ['200'] },
      { place: 'get /target', pathItem: false, parameters: true, requestBody: false, responses: ['200'] }
    ])
    assertEquals(planned.issues, plain.issues)
  })

  Deno.test(`${openapi} an operation's issues, and the issues of the refs it holds, are the same when pass 1 keeps no body`, () => {
    const document = toIssuesDocument(openapi)
    const files = assertSameBothWays({ document })
    const issues = toIssues(run({ document, onArtifact: () => {} }))

    assertEquals(Object.keys(files).filter(path => path.startsWith('operations/')).sort(), [
      'operations/target.get.generated.txt',
      'operations/warned.post.generated.txt'
    ])
    // The rebuilt operations read the parameter that `/target` refers to, and the path item's.
    assert(files['operations/target.get.generated.txt'].includes('parameters: limit\n'))
    assert(files['operations/warned.post.generated.txt'].includes('path item parameters: shared in query\n'))
    assertEquals(
      issues.map(({ type, location }) => `${type} ${location}`),
      [
        'UNEXPECTED_PROPERTY TEST:parse:paths:/warned:post:parameters:0:unexpected',
        'UNEXPECTED_PROPERTY TEST:parse:paths:/warned:post:responses:200:unexpected',
        'INVALID_OPERATION TEST:parse:paths:/failing:get',
        'INVALID_SCHEMA TEST:parse:components:schemas:Broken:properties:p',
        'INVALID_DEPENDENCY_REF TEST:parse:paths:/broken:get:responses:200:content:application/json:schema'
      ]
    )
  })

  Deno.test(`${openapi} the file plan reads the responses of each operation, built again, when a static reads them`, () => {
    const document = toResponsesDocument(openapi)
    const asked: OasOperation[] = []
    const given: string[] = []

    const files = assertSameBothWays({ document, onResponsesExportPath: () => {} })

    run({
      document,
      onArtifact: path => given.push(path),
      onResponsesExportPath: operation => asked.push(operation)
    })

    assert(files['responses/200.generated.txt'].includes('get /a'))
    assert(files['responses/201.generated.txt'].includes('get /b') && files['responses/201.generated.txt'].includes('get /c'))

    // The plan asks too, so each operation is asked for more than once, and always with its responses.
    assert(asked.length > 3)
    asked.forEach(operation => assertNotEquals(Object.keys(operation.responses), [], `${operation.method} ${operation.path}`))

    // The plan knows `responses/200`, so the run gives it as soon as /a has run, before /b's file.
    const [early, later] = ['responses/200.generated.txt', 'operations/b.get.generated.txt'].map(path => given.indexOf(path))

    assert(early !== -1 && later !== -1, given.join(', '))
    assert(early < later, given.join(', '))
  })
}
