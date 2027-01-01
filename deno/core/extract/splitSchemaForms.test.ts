/**
 * The step that writes the request form and the response form of a
 * component schema into a document, on documents as written
 * (skmtc/skmtc#807). `parse/schemaForms.test.ts` has the same through a
 * parse.
 */

import { assertEquals, assertStrictEquals } from '@std/assert'
import { splitSchemaForms } from '@/extract/splitSchemaForms.ts'

const text = { type: 'string' }
const readOnlyText = { type: 'string', readOnly: true }
const writeOnlyText = { type: 'string', writeOnly: true }
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const toObject = (properties: Record<string, unknown>, required?: string[]) => ({
  type: 'object',
  ...(required === undefined ? {} : { required }),
  properties
})
const toJson = (schema: unknown) => ({ content: { 'application/json': { schema } } })

/** The schemas that the operations of a test document use. */
type Uses = {
  /** The schema of the request body of `POST /request<index>`. */
  request?: unknown[]
  /** The schema of the `200` response of `GET /response<index>`. */
  response?: unknown[]
  /** The schema of the query parameter of `GET /parameter<index>`. */
  parameter?: unknown[]
  /** The schema of the request body of the webhook `hook<index>`. */
  webhook?: unknown[]
}

const toEntries = (schemas: unknown[] | undefined, toEntry: (schema: unknown, index: number) => [string, unknown]) =>
  Object.fromEntries((schemas ?? []).map(toEntry))

const toDocument = (openapi: string, schemas: Record<string, unknown>, uses: Uses) => ({
  openapi,
  info: { title: 't', version: '1' },
  paths: {
    ...toEntries(uses.request, (schema, index) => [
      `/request${index}`,
      { post: { requestBody: toJson(schema), responses: { '204': { description: 'ok' } } } }
    ]),
    ...toEntries(uses.response, (schema, index) => [
      `/response${index}`,
      { get: { responses: { '200': { description: 'ok', ...toJson(schema) } } } }
    ]),
    ...toEntries(uses.parameter, (schema, index) => [
      `/parameter${index}`,
      { get: { parameters: [{ name: 'filter', in: 'query', schema }], responses: { '204': { description: 'ok' } } } }
    ])
  },
  ...(uses.webhook === undefined
    ? {}
    : {
        webhooks: toEntries(uses.webhook, (schema, index) => [
          `hook${index}`,
          { post: { requestBody: toJson(schema), responses: { '204': { description: 'ok' } } } }
        ])
      }),
  components: { schemas }
})

const toDeepFrozen = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(toDeepFrozen)
    Object.freeze(value)
  }

  return value
}

/** The value at `keys` below `value`. */
const at = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>((below, key) => (typeof below === 'object' && below !== null ? Reflect.get(below, key) : undefined), value)

const toRequest = (document: unknown, index: number): unknown =>
  at(document, 'paths', `/request${index}`, 'post', 'requestBody', 'content', 'application/json', 'schema')

/** Runs the step on a document that cannot change, and gives the parts of the result that the tests read. */
const split = (openapi: string, schemas: Record<string, unknown>, uses: Uses) => {
  const document = toDeepFrozen(toDocument(openapi, schemas, uses))
  const result = splitSchemaForms(document)

  return {
    ...result,
    given: document,
    schemas: result.document.components.schemas,
    toRequest: (index: number): unknown => toRequest(result.document, index),
    toResponse: (index: number): unknown =>
      at(result.document, 'paths', `/response${index}`, 'get', 'responses', '200', 'content', 'application/json', 'schema'),
    toParameter: (index: number): unknown => at(result.document, 'paths', `/parameter${index}`, 'get', 'parameters', '0', 'schema')
  }
}

const record = toObject({ id: readOnlyText, name: text, created_on: readOnlyText }, ['id', 'name'])

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} a component that a request and a response share becomes its two forms`, () => {
    const result = split(openapi, { Record: record }, { request: [ref('Record')], response: [ref('Record')] })

    assertEquals(result.schemas, {
      RecordRequest: toObject({ name: text }, ['name']),
      RecordResponse: record
    })
    assertEquals(result.toRequest(0), ref('RecordRequest'))
    assertEquals(result.toResponse(0), ref('RecordResponse'))
    assertEquals(result.forms, {
      RecordRequest: { source: 'Record', side: 'request' },
      RecordResponse: { source: 'Record', side: 'response' }
    })
    assertEquals(result.removed, ['Record'])
  })

  Deno.test(`${openapi} a document with no readOnly and no writeOnly is given back`, () => {
    const result = split(openapi, { Record: toObject({ name: text }) }, { request: [ref('Record')], response: [ref('Record')] })

    assertStrictEquals(result.document, result.given)
    assertEquals(result.forms, {})
    assertEquals(result.changed, [])
    assertStrictEquals(result.refs, undefined)
  })

  Deno.test(`${openapi} a component whose two forms are equal is not split`, () => {
    const result = split(
      openapi,
      {
        Plain: toObject({ name: text }),
        // `readOnly` on a schema that is not a property leaves nothing out.
        Marked: { type: 'object', readOnly: true, properties: { tags: { type: 'array', items: readOnlyText } } },
        Mixed: { allOf: [{ type: 'object', readOnly: true, properties: { name: text } }] }
      },
      {
        request: [ref('Plain'), ref('Marked'), ref('Mixed'), { ...text, readOnly: true }],
        response: [ref('Plain'), ref('Marked'), ref('Mixed')]
      }
    )

    assertStrictEquals(result.document, result.given)
  })

  Deno.test(`${openapi} a schema that one side uses loses its properties where it is`, () => {
    const secret = toObject({ id: readOnlyText, name: text, password: writeOnlyText }, ['id', 'password'])
    const result = split(
      openapi,
      { Sent: secret, Given: secret },
      { request: [ref('Sent'), secret], response: [ref('Given'), secret], parameter: [secret] }
    )
    const sent = toObject({ name: text, password: writeOnlyText }, ['password'])
    const given = toObject({ id: readOnlyText, name: text }, ['id'])

    assertEquals(result.schemas, { Sent: sent, Given: given })
    assertEquals(result.toRequest(1), sent)
    assertEquals(result.toResponse(1), given)
    assertEquals(result.toParameter(0), sent)
    assertEquals(result.forms, {})
    assertEquals(result.removed, [])
    assertEquals(
      result.changed.map(({ pointer }) => pointer),
      [
        '#/paths/~1request1/post/requestBody/content/application~1json/schema',
        '#/paths/~1response1/get/responses/200/content/application~1json/schema',
        '#/paths/~1parameter0/get/parameters/0/schema',
        '#/components/schemas/Sent',
        '#/components/schemas/Given'
      ]
    )
    // What does not change is the same object.
    assertStrictEquals(result.toRequest(0), toRequest(result.given, 0))
  })

  Deno.test(`${openapi} required with nothing left is left out`, () => {
    const result = split(openapi, { Sent: toObject({ id: readOnlyText, name: text }, ['id']) }, { request: [ref('Sent')] })

    assertEquals(result.schemas, { Sent: toObject({ name: text }) })
  })

  Deno.test(`${openapi} a component that refers to a split component is split, through two levels`, () => {
    const result = split(
      openapi,
      {
        Cart: toObject({ orders: { type: 'array', items: ref('Order') } }),
        Order: toObject({ customer: ref('Customer'), note: text }),
        Customer: toObject({ id: readOnlyText, name: text }),
        Plain: toObject({ name: text })
      },
      { request: [ref('Cart'), ref('Plain')], response: [ref('Cart'), ref('Plain')] }
    )

    assertEquals(result.schemas, {
      Plain: toObject({ name: text }),
      CartRequest: toObject({ orders: { type: 'array', items: ref('OrderRequest') } }),
      CartResponse: toObject({ orders: { type: 'array', items: ref('OrderResponse') } }),
      OrderRequest: toObject({ customer: ref('CustomerRequest'), note: text }),
      OrderResponse: toObject({ customer: ref('CustomerResponse'), note: text }),
      CustomerRequest: toObject({ name: text }),
      CustomerResponse: toObject({ id: readOnlyText, name: text })
    })
    assertEquals(result.toRequest(1), ref('Plain'))
    assertStrictEquals(result.schemas.Plain, result.given.components.schemas.Plain)
  })

  Deno.test(`${openapi} a side does not reach a component through a property that its form leaves out`, () => {
    const customer = toObject({ id: readOnlyText, name: text })
    const result = split(
      openapi,
      { Order: toObject({ customer: { allOf: [ref('Customer')], readOnly: true }, note: text }), Customer: customer },
      { request: [ref('Order')], response: [ref('Order')] }
    )

    assertEquals(result.schemas, {
      Customer: customer,
      OrderRequest: toObject({ note: text }),
      OrderResponse: toObject({ customer: { allOf: [ref('Customer')], readOnly: true }, note: text })
    })
  })

  Deno.test(`${openapi} a cycle of one and of two components refers to its own forms`, () => {
    const result = split(
      openapi,
      {
        Node: toObject({ id: readOnlyText, children: { type: 'array', items: ref('Node') } }),
        Folder: toObject({ id: readOnlyText, files: { type: 'array', items: ref('File') } }),
        File: toObject({ folder: ref('Folder') })
      },
      { request: [ref('Node'), ref('Folder')], response: [ref('Node'), ref('Folder')] }
    )

    assertEquals(result.schemas, {
      NodeRequest: toObject({ children: { type: 'array', items: ref('NodeRequest') } }),
      NodeResponse: toObject({ id: readOnlyText, children: { type: 'array', items: ref('NodeResponse') } }),
      FolderRequest: toObject({ files: { type: 'array', items: ref('FileRequest') } }),
      FolderResponse: toObject({ id: readOnlyText, files: { type: 'array', items: ref('FileResponse') } }),
      FileRequest: toObject({ folder: ref('FolderRequest') }),
      FileResponse: toObject({ folder: ref('FolderResponse') })
    })
  })

  Deno.test(`${openapi} an allOf and a oneOf with a discriminator mapping point at the forms`, () => {
    const result = split(
      openapi,
      {
        Animal: toObject({ id: readOnlyText, kind: text }),
        Dog: { allOf: [ref('Animal'), toObject({ bark: text })] },
        Cat: { allOf: [ref('Animal'), toObject({ purr: text })] },
        Pet: {
          oneOf: [ref('Dog'), ref('Cat')],
          discriminator: { propertyName: 'kind', mapping: { dog: '#/components/schemas/Dog', cat: 'Cat', other: 'https://example.com/other' } }
        }
      },
      { request: [ref('Pet')], response: [ref('Pet')] }
    )

    assertEquals(result.schemas.DogRequest, { allOf: [ref('AnimalRequest'), toObject({ bark: text })] })
    assertEquals(result.schemas.PetRequest, {
      oneOf: [ref('DogRequest'), ref('CatRequest')],
      discriminator: {
        propertyName: 'kind',
        mapping: { dog: '#/components/schemas/DogRequest', cat: 'CatRequest', other: 'https://example.com/other' }
      }
    })
    assertEquals(result.schemas.PetResponse, {
      oneOf: [ref('DogResponse'), ref('CatResponse')],
      discriminator: {
        propertyName: 'kind',
        mapping: { dog: '#/components/schemas/DogResponse', cat: 'CatResponse', other: 'https://example.com/other' }
      }
    })
    assertEquals(Object.keys(result.schemas), [
      'AnimalRequest',
      'AnimalResponse',
      'DogRequest',
      'DogResponse',
      'CatRequest',
      'CatResponse',
      'PetRequest',
      'PetResponse'
    ])
  })

  Deno.test(`${openapi} a property that refers to a component marked readOnly is left out`, () => {
    const result = split(
      openapi,
      {
        Id: readOnlyText,
        Alias: ref('Id'),
        Record: toObject({
          id: ref('Id'),
          alias: ref('Alias'),
          // A member of the property's `allOf` has the keyword, or refers to a schema that has it.
          owner: { allOf: [ref('Id')] },
          editor: { allOf: [ref('Name'), { readOnly: true }] },
          viewer: { allOf: [{ allOf: [ref('Alias')] }] },
          // `oneOf` does not say that the property is `readOnly`.
          either: { oneOf: [ref('Id'), ref('Name')] },
          name: ref('Name')
        }),
        Name: text
      },
      { request: [ref('Record')], response: [ref('Record')] }
    )

    assertEquals(result.schemas.RecordRequest, toObject({ either: { oneOf: [ref('Id'), ref('Name')] }, name: ref('Name') }))
    // The keyword on what is not a property stays as written.
    assertEquals(result.schemas.Id, readOnlyText)
    assertEquals(Object.keys(result.schemas), ['Id', 'Alias', 'Name', 'RecordRequest', 'RecordResponse'])
  })

  Deno.test(`${openapi} a component that a parameter and a response use is split`, () => {
    const result = split(
      openapi,
      { Filter: toObject({ id: readOnlyText, name: text }) },
      { parameter: [ref('Filter')], response: [ref('Filter')] }
    )

    assertEquals(result.toParameter(0), ref('FilterRequest'))
    assertEquals(Object.keys(result.schemas), ['FilterRequest', 'FilterResponse'])
  })

  Deno.test(`${openapi} a writeOnly property that is required is left out of the response form`, () => {
    const result = split(
      openapi,
      { Account: toObject({ name: text, password: writeOnlyText }, ['name', 'password']) },
      { request: [ref('Account')], response: [ref('Account')] }
    )

    assertEquals(result.schemas, {
      AccountRequest: toObject({ name: text, password: writeOnlyText }, ['name', 'password']),
      AccountResponse: toObject({ name: text }, ['name'])
    })
  })

  Deno.test(`${openapi} a taken name gets a counter`, () => {
    const result = split(
      openapi,
      { Record: record, RecordRequest: toObject({ name: text }), RecordResponse2: text },
      { request: [ref('Record')], response: [ref('Record')] }
    )

    assertEquals(Object.keys(result.schemas), ['RecordRequest', 'RecordResponse2', 'RecordRequest2', 'RecordResponse'])
    assertEquals(result.toRequest(0), ref('RecordRequest2'))
    assertEquals(result.forms.RecordRequest2, { source: 'Record', side: 'request' })
  })

  Deno.test(`${openapi} a component that no operation reaches is left as written, and keeps what it refers to`, () => {
    const unused = toObject({ id: readOnlyText, record: ref('Record') })
    const result = split(
      openapi,
      { Record: record, Unused: unused, Other: toObject({ unused: ref('Unused') }) },
      { request: [ref('Record')], response: [ref('Record')] }
    )

    assertEquals(Object.keys(result.schemas), ['Record', 'Unused', 'Other', 'RecordRequest', 'RecordResponse'])
    assertStrictEquals(result.schemas.Record, result.given.components.schemas.Record)
    assertStrictEquals(result.schemas.Unused, result.given.components.schemas.Unused)
    assertEquals(result.removed, [])
  })

  Deno.test(`${openapi} a $ref to a place below a split component stays, and keeps the component`, () => {
    const result = split(
      openapi,
      { Record: record, Label: toObject({ name: { $ref: '#/components/schemas/Record/properties/name' } }) },
      { request: [ref('Record'), ref('Label')], response: [ref('Record')] }
    )

    assertEquals(Object.keys(result.schemas), ['Record', 'Label', 'RecordRequest', 'RecordResponse'])
  })

  Deno.test(`${openapi} the $refs of the result are those that it has`, () => {
    const result = split(openapi, { Record: record }, { request: [ref('Record')], response: [ref('Record')] })

    assertEquals(result.refs, [ref('RecordRequest'), ref('RecordResponse')])
  })
}

Deno.test('3.0.3 a keyword beside a $ref has no effect', () => {
  const schemas = { Record: toObject({ name: { ...ref('Name'), readOnly: true }, first: { allOf: [{ ...ref('Name'), readOnly: true }] } }), Name: text }
  const result = split('3.0.3', schemas, { request: [ref('Record')], response: [ref('Record')] })

  assertStrictEquals(result.document, result.given)
})

for (const openapi of ['3.1.0', '3.2.0']) {
  Deno.test(`${openapi} a keyword beside a $ref leaves the property out`, () => {
    const result = split(
      openapi,
      { Record: toObject({ name: { ...ref('Name'), readOnly: true }, title: ref('Name') }), Name: text },
      { request: [ref('Record')], response: [ref('Record')] }
    )

    assertEquals(result.schemas.RecordRequest, toObject({ title: ref('Name') }))
  })

  Deno.test(`${openapi} a component that only a webhook uses is left as written`, () => {
    const result = split(
      openapi,
      { Record: record, Event: toObject({ id: readOnlyText, record: ref('Record') }) },
      { request: [ref('Record')], response: [ref('Record')], webhook: [ref('Event'), ref('Record')] }
    )

    assertEquals(Object.keys(result.schemas), ['Record', 'Event', 'RecordRequest', 'RecordResponse'])
    assertStrictEquals(result.document.webhooks, result.given.webhooks)
  })
}

Deno.test('3.2.0 the itemSchema of a media type is a position as its schema is', () => {
  const toStream = (itemSchema: unknown) => ({ content: { 'application/jsonl': { itemSchema } } })
  const document = {
    openapi: '3.2.0',
    info: { title: 't', version: '1' },
    paths: {
      '/events': {
        post: { requestBody: toStream(ref('Event')), responses: { '200': { description: 'ok', ...toStream(ref('Event')) } } }
      }
    },
    components: { schemas: { Event: toObject({ id: readOnlyText, name: text }) } }
  }
  const result = splitSchemaForms(document)

  assertEquals(at(result.document, 'paths', '/events', 'post', 'requestBody'), toStream(ref('EventRequest')))
  assertEquals(
    at(result.document, 'paths', '/events', 'post', 'responses', '200', 'content'),
    toStream(ref('EventResponse')).content
  )
})

Deno.test('a value that is no document is given back', () => {
  assertStrictEquals(splitSchemaForms('text').document, 'text')
  assertEquals(splitSchemaForms({ readOnly: true }).document, { readOnly: true })
})
