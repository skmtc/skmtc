import { toSchemaRef } from '@/test/toSchemaRef.ts'
import { assert, assertEquals, assertThrows } from '@std/assert'
import { OasObject } from '@/oas/object/Object.ts'
import { OasArray } from '@/oas/array/Array.ts'
import { OasString } from '@/oas/string/String.ts'
import { OasInteger } from '@/oas/integer/Integer.ts'
import { OasUnion } from '@/oas/union/Union.ts'
import { OasDiscriminator } from '@/oas/discriminator/Discriminator.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { OasResponse } from '@/oas/response/Response.ts'
import { OasRequestBody } from '@/oas/requestBody/RequestBody.ts'
import { OasMediaType } from '@/oas/mediaType/MediaType.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasComponents } from '@/oas/components/Components.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import type { OasSchema, OasFlatSchema } from '@/oas/schema/Schema.ts'
import { toOasParsedDocument } from '@/types/SkmtcDocument.ts'
import { toRefParseContextStub } from '@/test/mockParseContext.ts'
import { toSchemaRefs } from '@/test/toSchemaRefs.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { Maybe, Present, nothing } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'

// A parse context whose document holds `schemas` in components, so `OasRef`s
// constructed against it resolve.
const toContext = (
  schemas: Record<string, OasSchema | OasRef<'schema'>> = {}
): ParseContextType => {
  const document = new OasDocument({
    openapi: '3.0.0',
    info: new OasInfo({ ...fillers.OasInfo, title: 'Test API', version: '1.0.0' }),
    operations: [],
    components: new OasComponents({ schemas })
  })

  return toRefParseContextStub(toOasParsedDocument(document))
}

const schemaRef = ($ref: string, context: ParseContextType): OasRef<'schema'> =>
  new OasRef<'schema'>({ refType: 'schema', $ref }, context)

const jsonResponse = (schema: OasFlatSchema | OasRef<'schema'>) =>
  new OasResponse({
    ...fillers.OasResponse,
    description: new Present('ok'),
    content: { 'application/json': new OasMediaType({ ...fillers.OasMediaType, schema: new Present(schema.isRef() ? schema : toSchemaRef(schema)), mediaType: 'application/json' }) }
  })

const jsonRequestBody = (schema: OasFlatSchema | OasRef<'schema'>) =>
  new OasRequestBody({
    ...fillers.OasRequestBody,
    content: { 'application/json': new OasMediaType({ ...fillers.OasMediaType, schema: new Present(schema.isRef() ? schema : toSchemaRef(schema)), mediaType: 'application/json' }) }
  })

const operation = (fields: {
  responses?: OasOperation['responses']
  requestBody?: OasRequestBody
}) =>
  new OasOperation({
    ...fillers.OasOperation,
    path: '/things',
    method: 'get',
    pathItem: nothing,
    responses: fields.responses ?? {},
    requestBody: Maybe.fromUndefined(fields.requestBody)
  })

// --- schema traversal -------------------------------------------------------

Deno.test('traverseSchema: empty path returns the value unchanged', () => {
  const schema = new OasObject({ ...fillers.OasObject, properties: { name: new OasString(fillers.OasString) } })
  assertEquals(traverseSchema(schema, []), schema)
})

Deno.test('traverseSchema: descends an object property', () => {
  const schema = new OasObject({ ...fillers.OasObject, properties: { name: new OasString(fillers.OasString), age: new OasInteger(fillers.OasInteger) } })
  assert(traverseSchema(schema, ['name']) instanceof OasString)
  assert(traverseSchema(schema, ['age']) instanceof OasInteger)
})

Deno.test('traverseSchema: array needs an explicit "items" segment', () => {
  const array = new OasArray({ ...fillers.OasArray, items: new OasString(fillers.OasString) })
  assert(traverseSchema(array, []) instanceof OasArray)
  assert(traverseSchema(array, ['items']) instanceof OasString)
})

Deno.test('traverseSchema: nested object -> array -> items', () => {
  const context = toContext({
    Item: new OasObject({ ...fillers.OasObject, properties: { id: new OasString(fillers.OasString) } }),
    Pagination: new OasObject({ ...fillers.OasObject, properties: { total: new OasInteger(fillers.OasInteger) } })
  })
  const schema = new OasObject({
    ...fillers.OasObject,
    properties: {
      data: new OasArray({ ...fillers.OasArray, items: schemaRef('#/components/schemas/Item', context) }),
      pagination: schemaRef('#/components/schemas/Pagination', context)
    }
  })
  // targets the list item, regardless of the pagination sibling
  assert(traverseSchema(schema, ['data', 'items', 'id']) instanceof OasString)
  assert(traverseSchema(schema, ['data']) instanceof OasArray)
})

Deno.test('traverseSchema: resolves a ref to descend, but leaves the final value a ref', () => {
  const context = toContext({ User: new OasObject({ ...fillers.OasObject, properties: { name: new OasString(fillers.OasString) } }) })
  const schema = new OasObject({
    ...fillers.OasObject,
    properties: { user: schemaRef('#/components/schemas/User', context) }
  })

  // final value stays a ref (refName preserved)
  const target = traverseSchema(schema, ['user'])
  assert(target.isRef())

  // resolved when the path descends through it
  assert(traverseSchema(schema, ['user', 'name']) instanceof OasString)
})

// --- union member selection -------------------------------------------------

Deno.test('traverseSchema: union member by index', () => {
  const union = new OasUnion({ ...fillers.OasUnion, members: [new OasString(fillers.OasString), new OasInteger(fillers.OasInteger)] })
  assert(traverseSchema(union, ['[1]']) instanceof OasInteger)
})

Deno.test('traverseSchema: union member by refName and by discriminator', () => {
  const context = toContext({
    Circle: new OasObject({ ...fillers.OasObject, properties: { radius: new OasInteger(fillers.OasInteger) } }),
    Square: new OasObject({ ...fillers.OasObject, properties: { side: new OasInteger(fillers.OasInteger) } })
  })
  const union = new OasUnion({
    ...fillers.OasUnion,
    members: [
      schemaRef('#/components/schemas/Circle', context),
      schemaRef('#/components/schemas/Square', context)
    ],
    discriminator: new Present(
      new OasDiscriminator({
        ...fillers.OasDiscriminator,
        propertyName: 'type',
        mapping: { circle: '#/components/schemas/Circle', square: '#/components/schemas/Square' }
      })
    )
  })

  assert(traverseSchema(union, ['$Circle', 'radius']) instanceof OasInteger)
  assert(traverseSchema(union, ['{type:circle}', 'radius']) instanceof OasInteger)
  assert(traverseSchema(union, ['[1]', 'side']) instanceof OasInteger)
})

// --- error cases ------------------------------------------------------------

Deno.test('traverseSchema: throws on a missing property', () => {
  const schema = new OasObject({ ...fillers.OasObject, properties: { name: new OasString(fillers.OasString) } })
  assertThrows(() => traverseSchema(schema, ['missing']), Error, 'not a property')
})

Deno.test('traverseSchema: throws on a non-"items" array segment', () => {
  const array = new OasArray({ ...fillers.OasArray, items: new OasString(fillers.OasString) })
  assertThrows(() => traverseSchema(array, ['0']), Error, 'use "items"')
})

Deno.test('traverseSchema: throws when descending into a scalar', () => {
  assertThrows(() => traverseSchema(new OasString(fillers.OasString), ['nope']), Error, 'cannot traverse')
})

Deno.test('traverseSchema: throws on a plain (un-prefixed) union segment', () => {
  const union = new OasUnion({ ...fillers.OasUnion, members: [new OasString(fillers.OasString), new OasInteger(fillers.OasInteger)] })
  assertThrows(() => traverseSchema(union, ['Circle']), Error, 'not a valid union selector')
})

Deno.test('traverseSchema: throws on an out-of-range union index', () => {
  const union = new OasUnion({ ...fillers.OasUnion, members: [new OasString(fillers.OasString)] })
  assertThrows(() => traverseSchema(union, ['[5]']), Error, 'out of range')
})

// --- OasRef.traverse --------------------------------------------------------

Deno.test('OasRef.traverse: throws for a non-schema ref', () => {
  const context = toContext()
  const responseRef = new OasRef<'response'>(
    { refType: 'response', $ref: '#/components/responses/Err' },
    context
  )
  assertThrows(() => responseRef.traverse(['x']), Error, 'not yet supported')
})

// --- OasOperation.traverse --------------------------------------------------

Deno.test('OasOperation.traverse: SuccessResponse root', () => {
  const { ref } = toSchemaRefs(ref => ({
    Item: new OasObject({ ...fillers.OasObject, properties: { id: new OasString(fillers.OasString) } }),
    List: new OasObject({ ...fillers.OasObject, properties: { data: new OasArray({ ...fillers.OasArray, items: ref('Item') }) } })
  }))
  const op = operation({ responses: { '200': jsonResponse(ref('List')) } })
  const root = op.traverse(['SuccessResponse'])

  assert(root.isRef())
  assert(root.resolve() instanceof OasObject)
  assert(op.traverse(['SuccessResponse', 'data', 'items', 'id']) instanceof OasString)
})

Deno.test('OasOperation.traverse: RequestBody root', () => {
  const op = operation({
    requestBody: jsonRequestBody(
      schemaRef('#/components/schemas/Body', toContext({ Body: new OasObject({ ...fillers.OasObject, properties: { email: new OasString(fillers.OasString) } }) }))
    )
  })

  assert(op.traverse(['RequestBody', 'email']) instanceof OasString)
})

Deno.test('OasOperation.traverse: throws on an unknown root', () => {
  const op = operation({ responses: { '200': jsonResponse(new OasString(fillers.OasString)) } })
  assertThrows(() => op.traverse(['Nope']), Error, 'SuccessResponse')
})

Deno.test('OasOperation.traverse: throws when the root body schema is absent', () => {
  const op = operation({ responses: {} })
  assertThrows(() => op.traverse(['SuccessResponse']), Error, 'success response')
})
