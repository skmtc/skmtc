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
import { Present } from '@/dsl/Nothing.ts'

// A parse context whose document holds `schemas` in components, so `OasRef`s
// constructed against it resolve.
const toContext = (
  schemas: Record<string, OasSchema | OasRef<'schema'>> = {}
): ParseContextType => {
  const document = new OasDocument({
    openapi: '3.0.0',
    info: new OasInfo({ ...OasInfo.filler, title: 'Test API', version: '1.0.0' }),
    operations: [],
    components: new OasComponents({ schemas })
  })

  return toRefParseContextStub(toOasParsedDocument(document))
}

const schemaRef = ($ref: string, context: ParseContextType): OasRef<'schema'> =>
  new OasRef<'schema'>({ refType: 'schema', $ref }, context)

const jsonResponse = (schema: OasFlatSchema | OasRef<'schema'>) =>
  new OasResponse({
    ...OasResponse.filler,
    description: new Present('ok'),
    content: { 'application/json': new OasMediaType({ schema, mediaType: 'application/json' }) }
  })

const jsonRequestBody = (schema: OasFlatSchema | OasRef<'schema'>) =>
  new OasRequestBody({
    ...OasRequestBody.filler,
    content: { 'application/json': new OasMediaType({ schema, mediaType: 'application/json' }) }
  })

const operation = (fields: {
  responses?: OasOperation['responses']
  requestBody?: OasRequestBody
}) =>
  new OasOperation({
    ...OasOperation.filler,
    path: '/things',
    method: 'get',
    pathItem: undefined,
    responses: fields.responses ?? {},
    requestBody: fields.requestBody
  })

// --- schema traversal -------------------------------------------------------

Deno.test('traverseSchema: empty path returns the value unchanged', () => {
  const schema = new OasObject({ ...OasObject.filler, properties: { name: new OasString(OasString.filler) } })
  assertEquals(traverseSchema(schema, []), schema)
})

Deno.test('traverseSchema: descends an object property', () => {
  const schema = new OasObject({ ...OasObject.filler, properties: { name: new OasString(OasString.filler), age: new OasInteger(OasInteger.filler) } })
  assert(traverseSchema(schema, ['name']) instanceof OasString)
  assert(traverseSchema(schema, ['age']) instanceof OasInteger)
})

Deno.test('traverseSchema: array needs an explicit "items" segment', () => {
  const array = new OasArray({ ...OasArray.filler, items: new OasString(OasString.filler) })
  assert(traverseSchema(array, []) instanceof OasArray)
  assert(traverseSchema(array, ['items']) instanceof OasString)
})

Deno.test('traverseSchema: nested object -> array -> items', () => {
  const context = toContext({
    Item: new OasObject({ ...OasObject.filler, properties: { id: new OasString(OasString.filler) } }),
    Pagination: new OasObject({ ...OasObject.filler, properties: { total: new OasInteger(OasInteger.filler) } })
  })
  const schema = new OasObject({
    ...OasObject.filler,
    properties: {
      data: new OasArray({ ...OasArray.filler, items: schemaRef('#/components/schemas/Item', context) }),
      pagination: schemaRef('#/components/schemas/Pagination', context)
    }
  })
  // targets the list item, regardless of the pagination sibling
  assert(traverseSchema(schema, ['data', 'items', 'id']) instanceof OasString)
  assert(traverseSchema(schema, ['data']) instanceof OasArray)
})

Deno.test('traverseSchema: resolves a ref to descend, but leaves the final value a ref', () => {
  const context = toContext({ User: new OasObject({ ...OasObject.filler, properties: { name: new OasString(OasString.filler) } }) })
  const schema = new OasObject({
    ...OasObject.filler,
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
  const union = new OasUnion({ ...OasUnion.filler, members: [new OasString(OasString.filler), new OasInteger(OasInteger.filler)] })
  assert(traverseSchema(union, ['[1]']) instanceof OasInteger)
})

Deno.test('traverseSchema: union member by refName and by discriminator', () => {
  const context = toContext({
    Circle: new OasObject({ ...OasObject.filler, properties: { radius: new OasInteger(OasInteger.filler) } }),
    Square: new OasObject({ ...OasObject.filler, properties: { side: new OasInteger(OasInteger.filler) } })
  })
  const union = new OasUnion({
    ...OasUnion.filler,
    members: [
      schemaRef('#/components/schemas/Circle', context),
      schemaRef('#/components/schemas/Square', context)
    ],
    discriminator: new OasDiscriminator({
      propertyName: 'type',
      mapping: { circle: '#/components/schemas/Circle', square: '#/components/schemas/Square' }
    })
  })

  assert(traverseSchema(union, ['$Circle', 'radius']) instanceof OasInteger)
  assert(traverseSchema(union, ['{type:circle}', 'radius']) instanceof OasInteger)
  assert(traverseSchema(union, ['[1]', 'side']) instanceof OasInteger)
})

// --- error cases ------------------------------------------------------------

Deno.test('traverseSchema: throws on a missing property', () => {
  const schema = new OasObject({ ...OasObject.filler, properties: { name: new OasString(OasString.filler) } })
  assertThrows(() => traverseSchema(schema, ['missing']), Error, 'not a property')
})

Deno.test('traverseSchema: throws on a non-"items" array segment', () => {
  const array = new OasArray({ ...OasArray.filler, items: new OasString(OasString.filler) })
  assertThrows(() => traverseSchema(array, ['0']), Error, 'use "items"')
})

Deno.test('traverseSchema: throws when descending into a scalar', () => {
  assertThrows(() => traverseSchema(new OasString(OasString.filler), ['nope']), Error, 'cannot traverse')
})

Deno.test('traverseSchema: throws on a plain (un-prefixed) union segment', () => {
  const union = new OasUnion({ ...OasUnion.filler, members: [new OasString(OasString.filler), new OasInteger(OasInteger.filler)] })
  assertThrows(() => traverseSchema(union, ['Circle']), Error, 'not a valid union selector')
})

Deno.test('traverseSchema: throws on an out-of-range union index', () => {
  const union = new OasUnion({ ...OasUnion.filler, members: [new OasString(OasString.filler)] })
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
    Item: new OasObject({ ...OasObject.filler, properties: { id: new OasString(OasString.filler) } }),
    List: new OasObject({ ...OasObject.filler, properties: { data: new OasArray({ ...OasArray.filler, items: ref('Item') }) } })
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
      schemaRef('#/components/schemas/Body', toContext({ Body: new OasObject({ ...OasObject.filler, properties: { email: new OasString(OasString.filler) } }) }))
    )
  })

  assert(op.traverse(['RequestBody', 'email']) instanceof OasString)
})

Deno.test('OasOperation.traverse: throws on an unknown root', () => {
  const op = operation({ responses: { '200': jsonResponse(new OasString(OasString.filler)) } })
  assertThrows(() => op.traverse(['Nope']), Error, 'SuccessResponse')
})

Deno.test('OasOperation.traverse: throws when the root body schema is absent', () => {
  const op = operation({ responses: {} })
  assertThrows(() => op.traverse(['SuccessResponse']), Error, 'success response')
})
