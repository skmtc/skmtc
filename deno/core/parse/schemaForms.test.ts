/**
 * The request form and the response form of a component schema, through a
 * parse (skmtc/skmtc#807). A component that a request and a response share,
 * with a `readOnly` or a `writeOnly` property, parses as two components.
 * `extract/splitSchemaForms.test.ts` has the step on documents as written.
 */

import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { extractInlineSchemas } from '@/extract/extractInlineSchemas.ts'
import { markPlannedParse, toDocumentSource } from '@/oas/document/documentSource.ts'
import { toWrittenSchemaPointer } from '@/oas/document/schemaForms.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'

const text = { type: 'string' }
const readOnlyText = { type: 'string', readOnly: true }
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const toObject = (properties: Record<string, unknown>, required?: string[]) => ({
  type: 'object',
  ...(required === undefined ? {} : { required }),
  properties
})
/** An object as `toJsonSchema` writes it: it closes an object that says nothing. */
const toClosed = (properties: Record<string, unknown>, required?: string[]) => ({
  ...toObject(properties, required),
  additionalProperties: false
})
const toJson = (schema: unknown) => ({ content: { 'application/json': { schema } } })

/** A document in which `POST /records` takes `request` and gives `response`. */
const toDocument = (openapi: string, schemas: Record<string, unknown>, request: unknown, response: unknown) => ({
  openapi,
  info: { title: 't', version: '1' },
  paths: {
    '/records': {
      post: { requestBody: toJson(request), responses: { '200': { description: 'ok', ...toJson(response) } } }
    }
  },
  components: { schemas }
})

type ParseArgs = {
  document: unknown
  /** Parses as pass 1 of a run that gives files early, which builds each schema again when it is read. */
  planned?: boolean
}

const parse = ({ document, planned = false }: ParseArgs) => {
  const context = new ParseContext({
    // Documents in the wild hold what the parser's input type does not allow.
    input: { type: 'oas', value: toDocumentObject(JSON.parse(JSON.stringify(document)), 'the test document') },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  if (planned) {
    markPlannedParse(context)
  }

  const parsed = context.parse(new StackTrail(['TEST']))

  assert(parsed.type === 'oas')

  const { value } = parsed
  const source = toDocumentSource(value)
  const schemas: Record<string, unknown> = Object.fromEntries(
    value.components.toSchemasRefNames().flatMap(name => {
      const schema = source === undefined ? value.components.schemas[name] : source.toSchema(name)

      return schema === undefined ? [] : [[name, JSON.parse(JSON.stringify(toJsonSchema(schema, { resolve: false })))]]
    })
  )
  const [operation] = value.operations
  const body = operation?.requestBody.map(requestBody => requestBody.resolve().toSchema('application/json'))
  const response = operation?.responses['200']?.resolve().toSchema('application/json')

  return {
    value,
    schemas,
    operations: value.operations.length,
    issues: context.issues.map(({ level, type, location, message }) => ({ level, type, location, message })),
    toBodyRef: () => body?.valueOr(undefined),
    toResponseRef: () => response?.valueOr(undefined)
  }
}

const record = toObject({ id: readOnlyText, name: text, created_on: readOnlyText }, ['id', 'name'])

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} a component that a request and a response share parses as its two forms`, () => {
    const { schemas, issues, toBodyRef, toResponseRef } = parse({
      document: toDocument(openapi, { Record: record }, ref('Record'), ref('Record'))
    })

    assertEquals(schemas, {
      RecordRequest: toClosed({ name: text }, ['name']),
      RecordResponse: toClosed({ id: readOnlyText, name: text, created_on: readOnlyText }, ['id', 'name'])
    })
    assertEquals(issues, [])

    const body = toBodyRef()
    const response = toResponseRef()

    assertEquals(body?.$ref, '#/components/schemas/RecordRequest')
    assertEquals(response?.$ref, '#/components/schemas/RecordResponse')
    // A form is a component of the document, and says which component it is a form of.
    assertEquals(body?.origin, 'document')
    assertEquals(body?.form.valueOr(undefined), { source: 'Record', side: 'request' })
    assertEquals(response?.form.valueOr(undefined), { source: 'Record', side: 'response' })
  })

  Deno.test(`${openapi} a component with no such property parses as one component`, () => {
    const { schemas, toBodyRef } = parse({
      document: toDocument(openapi, { Record: toObject({ name: text }) }, ref('Record'), ref('Record'))
    })

    assertEquals(Object.keys(schemas), ['Record'])
    assertEquals(toBodyRef()?.form.isNothing(), true)
  })

  Deno.test(`${openapi} the request form of an allOf does not have the readOnly property of its base`, () => {
    const { schemas } = parse({
      document: toDocument(
        openapi,
        { Animal: toObject({ id: readOnlyText, kind: text }, ['id', 'kind']), Dog: { allOf: [ref('Animal'), toObject({ bark: text })] } },
        ref('Dog'),
        ref('Dog')
      )
    })

    assertEquals(schemas.DogRequest, toClosed({ kind: text, bark: text }, ['kind']))
    assertEquals(schemas.DogResponse, toClosed({ id: readOnlyText, kind: text, bark: text }, ['id', 'kind']))
    assertEquals(Object.keys(schemas), ['AnimalRequest', 'AnimalResponse', 'DogRequest', 'DogResponse'])
  })

  Deno.test(`${openapi} an inline request body loses its readOnly properties, and an inline object in a form has a key of its own`, () => {
    const order = toObject({ id: readOnlyText, address: toObject({ id: readOnlyText, street: text }) })
    const { schemas, toBodyRef } = parse({
      document: toDocument(openapi, { Order: order }, toObject({ id: readOnlyText, order: ref('Order') }), ref('Order'))
    })
    const body = toBodyRef()

    assertEquals(schemas[body?.refName ?? ''], toClosed({ order: ref('OrderRequest') }))
    assertEquals(schemas.OrderRequest, toClosed({ address: ref('OrderRequest_properties_address') }))
    assertEquals(schemas.OrderRequest_properties_address, toClosed({ street: text }))
    assertEquals(schemas.OrderResponse_properties_address, toClosed({ id: readOnlyText, street: text }))
  })

  Deno.test(`${openapi} a form is the same when a generator reads it after a planned parse`, () => {
    const document = toDocument(
      openapi,
      { Record: record, Order: toObject({ record: ref('Record'), address: toObject({ id: readOnlyText, street: text }) }) },
      ref('Order'),
      ref('Order')
    )
    const planned = parse({ document, planned: true })

    assertEquals(planned.schemas, parse({ document }).schemas)
    assertEquals(planned.schemas.OrderRequest, toClosed({ record: ref('RecordRequest'), address: ref('OrderRequest_properties_address') }))
    assertEquals(planned.issues, [])
  })

  Deno.test(`${openapi} a fault in a split component is reported one time, at the component that the author wrote`, () => {
    const { issues, schemas } = parse({
      document: toDocument(
        openapi,
        { Record: toObject({ id: readOnlyText, name: { type: 'string', example: 5 } }) },
        ref('Record'),
        ref('Record')
      )
    })

    assertEquals(Object.keys(schemas), ['RecordRequest', 'RecordResponse'])
    assertEquals(
      issues.map(({ level, type, location }) => ({ level, type, location })),
      [{ level: 'warning', type: 'INVALID_EXAMPLE', location: 'TEST:components:schemas:Record:properties:name:example' }]
    )
  })

  Deno.test(`${openapi} an allOf that cannot merge in a split component is reported one time, and names no form`, () => {
    const bad = { allOf: [toObject({ id: readOnlyText, other: ref('Other') }), text] }
    const { issues } = parse({
      document: toDocument(
        openapi,
        { Record: toObject({ id: readOnlyText, bad }), Other: toObject({ id: readOnlyText, name: text }) },
        ref('Record'),
        ref('Record')
      )
    })
    const faults = issues.filter(({ type }) => type === 'INVALID_SCHEMA')

    assertEquals(
      faults.map(({ location }) => location),
      ['TEST:components:schemas:Record:properties:bad']
    )
    assertEquals(
      issues.filter(({ message }) => message.includes('Request') || message.includes('Response')),
      []
    )
  })

  Deno.test(`${openapi} an error in a split component removes both forms and what uses them`, () => {
    const { issues, schemas, operations } = parse({
      document: toDocument(
        openapi,
        { Record: toObject({ id: readOnlyText, name: { not: text } }), Order: toObject({ record: ref('Record') }) },
        ref('Order'),
        ref('Order')
      )
    })

    assertEquals(schemas, {})
    assertEquals(operations, 0)
    assertEquals(
      issues.filter(({ type }) => type === 'INVALID_SCHEMA').map(({ location }) => location),
      ['TEST:components:schemas:Record:properties:name']
    )
    // Each message names the component that the author wrote, so the two forms give one issue.
    assertEquals(
      issues.filter(({ type, location }) => type === 'INVALID_DEPENDENCY_REF' && location.startsWith('TEST:components')),
      [
        {
          level: 'error',
          type: 'INVALID_DEPENDENCY_REF',
          location: 'TEST:components:schemas:Order:properties:record',
          message: issues.find(({ location }) => location === 'TEST:components:schemas:Order:properties:record')?.message ?? ''
        }
      ]
    )
    assert(issues.every(({ message, location }) => !`${message} ${location}`.includes('RecordRequest')))
  })

  Deno.test(`${openapi} extractInlineSchemas writes the forms, and its result parses to the same components`, () => {
    const document = toDocument(
      openapi,
      { Record: record, Order: toObject({ record: ref('Record'), address: toObject({ id: readOnlyText, street: text }) }) },
      toObject({ id: readOnlyText, order: ref('Order') }),
      { type: 'array', items: ref('Order') }
    )
    const step = extractInlineSchemas({ document: toDocumentObject(document, 'the test document') })
    const given = parse({ document })
    const moved = parse({ document: step.document })

    assertEquals(moved.schemas, given.schemas)
    assertEquals(moved.issues, given.issues)
    assertEquals(step.forms, {
      RecordRequest: { source: 'Record', side: 'request' },
      RecordResponse: { source: 'Record', side: 'response' },
      OrderRequest: { source: 'Order', side: 'request' },
      OrderResponse: { source: 'Order', side: 'response' }
    })
    assertEquals(moved.toBodyRef()?.resolve().isRef(), false)
    // The document that the step wrote has each form, with the component that it is a form of.
    assertEquals(Object.keys(Object(step.document.components?.schemas)).includes('Record'), false)
    assertEquals(Reflect.get(Object(step.document.components?.schemas?.OrderRequest), 'x-skmtc-form'), {
      source: 'Order',
      side: 'request'
    })
    assertEquals(toWrittenSchemaPointer(moved.value, '#/components/schemas/OrderRequest/properties/record'), '#/components/schemas/Order/properties/record')
    // The Overlay makes the forms first: a form is a new component, and the component that it replaces is removed.
    assertEquals(
      step.overlay?.actions.filter(action => 'remove' in action && action.target === "$['components']['schemas']['Record']").length,
      1
    )
    // A document that the step has read gives itself back.
    assertEquals(extractInlineSchemas({ document: step.document }).overlay, undefined)
  })

  Deno.test(`${openapi} a component that stays as written is one model, with a warning that says why`, () => {
    const label = toObject({ name: { $ref: '#/components/schemas/Record/properties/name' } })
    const { schemas, issues } = parse({ document: toDocument(openapi, { Record: record, Label: label }, ref('Record'), ref('Record')) })

    assertEquals(Object.keys(schemas), ['Record', 'Label'])
    assertEquals(issues, [
      {
        level: 'warning',
        type: 'SCHEMA_KEPT_AS_WRITTEN',
        location: 'TEST:components:schemas:Record',
        message:
          'This schema has "readOnly" or "writeOnly" properties, and a "$ref" points to a place below it, or below a schema that refers to it. So it has no request form and no response form: it is one model, with each property as the document has it.'
      }
    ])
  })

  Deno.test(`${openapi} a fault in a form of a component whose key has a sign names the component`, () => {
    const bad = { allOf: [toObject({ q: { type: 'array', items: { $ref: '#/components/schemas/a~1b' } } }), text] }
    const { issues } = parse({
      document: toDocument(openapi, { 'a/b': toObject({ id: readOnlyText, bad }) }, { $ref: '#/components/schemas/a~1b' }, { $ref: '#/components/schemas/a~1b' })
    })

    assert(issues.length > 0)
    assertEquals(
      issues.filter(({ message }) => message.includes('Request') || message.includes('Response')),
      []
    )
  })

  Deno.test(`${openapi} a file that is plain text in one form only has a warning for each form`, () => {
    const upload = toObject({ id: readOnlyText, file: { type: 'string', format: 'binary' } })
    const document = toDocument(openapi, { Upload: upload }, ref('Upload'), ref('Upload'))
    const post = document.paths['/records'].post
    const withBytes = { ...post, requestBody: { content: { ...post.requestBody.content, 'multipart/form-data': { schema: ref('Upload') } } } }
    const { issues } = parse({ document: { ...document, paths: { '/records': { post: withBytes } } } })
    const results = issues.filter(({ type }) => type === 'BINARY_IN_TEXT_POSITION').map(({ message }) => message.split('. ').at(-1))

    assertEquals(results.toSorted(), ['It is read as a plain string.', 'It stays a file, because a position that can carry bytes uses the schema too.'])
  })
}

Deno.test('3.2.0 a media type of components.mediaTypes gives no forms a second time', () => {
  const toMediaTypes = (withResponse: boolean) => {
    const content = { 'application/json': { $ref: '#/components/mediaTypes/Json' } }

    return {
      openapi: '3.2.0',
      info: { title: 't', version: '1' },
      paths: {
        '/records': {
          post: { requestBody: { content }, responses: { '200': { description: 'ok', ...(withResponse ? { content } : {}) } } }
        }
      },
      components: { mediaTypes: { Json: { schema: ref('Record') } }, schemas: { Record: record } }
    }
  }

  // Both sides read the media type, so it stays as written, and `Record` with it.
  const shared = extractInlineSchemas({ document: toDocumentObject(toMediaTypes(true), 'the test document') })

  assertEquals(shared.forms, {})
  assertEquals(shared.overlay, undefined)
  assertEquals(Object.keys(parse({ document: toMediaTypes(true) }).schemas), ['Record'])

  // One side reads it, so `Record` loses its `readOnly` properties where it is.
  const single = extractInlineSchemas({ document: toDocumentObject(toMediaTypes(false), 'the test document') })

  assertEquals(single.forms, {})
  assertEquals(Object(single.document.components?.schemas), { Record: toObject({ name: text }, ['name']) })
  assertEquals(extractInlineSchemas({ document: single.document }).overlay, undefined)
})
