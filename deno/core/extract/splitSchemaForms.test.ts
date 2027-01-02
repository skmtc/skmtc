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

  // A second run on the result changes nothing.
  assertStrictEquals(splitSchemaForms(result.document).document, result.document)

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

const toKept = (key: string, reason: string) => ({ pointer: `#/components/schemas/${key}`, reason })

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

    // `Unused` has no side, so `Record` has one model, as written.
    assertStrictEquals(result.document, result.given)
    assertEquals(result.kept, [toKept('Record', 'no-side')])
  })

  Deno.test(`${openapi} a component with a $ref to a place below it stays as written`, () => {
    const label = toObject({ name: { $ref: '#/components/schemas/Record/properties/name' } })
    const byComponent = split(openapi, { Record: record, Label: label }, { request: [ref('Record'), ref('Label')], response: [ref('Record')] })

    assertStrictEquals(byComponent.document, byComponent.given)
    assertEquals(byComponent.kept, [toKept('Record', 'ref-below')])

    // The `$ref` is in the schema of a position.
    const byPosition = split(
      openapi,
      { Record: record },
      { request: [ref('Record')], response: [toObject({ rid: { $ref: '#/components/schemas/Record/properties/id' } })] }
    )

    assertStrictEquals(byPosition.document, byPosition.given)
    assertEquals(byPosition.kept, [toKept('Record', 'ref-below')])

    // What the component refers to stays as written too, and each other component has its forms.
    const holder = toObject({ id: readOnlyText, owner: ref('Owner') })
    const owner = toObject({ id: readOnlyText, name: text })
    const byName = { $ref: '#/components/schemas/Holder/properties/owner' }
    const withOthers = split(
      openapi,
      { Holder: holder, Owner: owner, Record: record },
      { request: [ref('Holder'), ref('Record'), toObject({ o: byName })], response: [ref('Holder'), ref('Record')] }
    )

    assertEquals(Object.keys(withOthers.schemas), ['Holder', 'Owner', 'RecordRequest', 'RecordResponse'])
    assertEquals(withOthers.kept, [toKept('Holder', 'ref-below'), toKept('Owner', 'ref-below')])
  })

  Deno.test(`${openapi} the schema of a position that a $ref points to by its path stays as written`, () => {
    const source = '#/paths/~1request0/post/requestBody/content/application~1json/schema'
    const body = { $ref: source }
    const schemas = { Record: record }
    const inline = toObject({ id: readOnlyText, name: text, record: ref('Record') })
    const kept = [{ pointer: source, reason: 'ref-below' }, toKept('Record', 'ref-below')]

    const byResponse = split(openapi, schemas, { request: [inline], response: [body] })

    assertStrictEquals(byResponse.document, byResponse.given)
    assertEquals(byResponse.kept, kept)

    const byWebhook = split(openapi, schemas, { request: [inline], webhook: [body] })

    assertStrictEquals(byWebhook.document, byWebhook.given)

    // A `$ref` of the same side keeps it as written too.
    const bySameSide = split(openapi, schemas, { request: [inline, toObject({ again: body })] })

    assertStrictEquals(bySameSide.document, bySameSide.given)
    assertEquals(bySameSide.kept, kept)
  })

  Deno.test(`${openapi} a component that a place without a side uses too stays as written`, () => {
    const byWebhook = split(openapi, { Record: record }, { request: [ref('Record')], webhook: [ref('Record')] })

    assertStrictEquals(byWebhook.document, byWebhook.given)
    assertEquals(byWebhook.kept, [toKept('Record', 'no-side')])

    const secret = toObject({ name: text, token: writeOnlyText })
    const byResponse = split(openapi, { Secret: secret }, { response: [ref('Secret')], webhook: [ref('Secret')] })

    assertStrictEquals(byResponse.document, byResponse.given)

    // A component that no operation reaches is a place without a side too, and what it refers to stays as written.
    const unused = toObject({ record: ref('Record') })
    const owner = toObject({ id: readOnlyText, name: text })
    const holder = toObject({ id: readOnlyText, owner: ref('Owner') })
    const byUnused = split(openapi, { Record: holder, Owner: owner, Unused: unused }, { request: [ref('Record'), ref('Owner')] })

    assertStrictEquals(byUnused.document, byUnused.given)
    assertEquals(byUnused.kept, [toKept('Record', 'no-side'), toKept('Owner', 'no-side')])
  })

  // The request body is a component, and an operation and a webhook refer to it.
  Deno.test(`${openapi} a body that an operation and a webhook share stays as written`, () => {
    const toUser = () => ({ requestBody: { $ref: '#/components/requestBodies/B' }, responses: { '204': { description: 'ok' } } })
    const document = toDeepFrozen({
      openapi,
      info: { title: 't', version: '1' },
      paths: { '/a': { post: toUser() } },
      webhooks: { h: { post: toUser() } },
      components: { requestBodies: { B: toJson(toObject({ id: readOnlyText, record: ref('Record') }, ['id'])) }, schemas: { Record: record } }
    })
    const result = splitSchemaForms(document)

    assertStrictEquals(result.document, document)
    assertEquals(result.kept, [
      { pointer: '#/components/requestBodies/B/content/application~1json/schema', reason: 'no-side' },
      toKept('Record', 'no-side')
    ])

    // With no webhook the body is a position of the request.
    const { webhooks: _webhooks, ...alone } = document
    const changed = splitSchemaForms(alone)

    assertEquals(at(changed.document, 'components', 'requestBodies', 'B', 'content', 'application/json', 'schema'), toObject({ record: ref('Record') }))
    assertEquals(changed.kept, [])
  })

  // One object of the document is at two places, as a YAML anchor gives it.
  Deno.test(`${openapi} a body object that an operation and a webhook have stays as written`, () => {
    const user = { requestBody: toJson(ref('Record')), responses: { '204': { description: 'ok' } } }
    const document = {
      openapi,
      info: { title: 't', version: '1' },
      paths: { '/a': { post: user } },
      webhooks: { h: { post: user } },
      components: { schemas: { Record: record } }
    }
    const result = splitSchemaForms(document)

    assertStrictEquals(result.document, document)
    assertEquals(result.kept, [toKept('Record', 'no-side')])
  })

  Deno.test(`${openapi} a name that a form leaves out is not in a required of the same object`, () => {
    const base = toObject({ id: readOnlyText, name: text })
    const dog = { allOf: [ref('Base'), toObject({ bark: text }, ['id', 'bark'])] }
    const byRef = split(openapi, { Base: base, Dog: dog }, { request: [ref('Dog')], response: [ref('Dog')] })

    assertEquals(byRef.schemas.DogRequest, { allOf: [ref('BaseRequest'), toObject({ bark: text }, ['bark'])] })
    assertEquals(byRef.schemas.DogResponse, { allOf: [ref('BaseResponse'), toObject({ bark: text }, ['id', 'bark'])] })

    const inPlace = split(
      openapi,
      {},
      {
        request: [
          { allOf: [toObject({ id: readOnlyText, bark: text }), { required: ['id'] }] },
          { ...toObject({ id: readOnlyText, a: text, b: text }), anyOf: [{ required: ['id', 'a'] }, { required: ['b'] }] },
          { required: ['id'], oneOf: [toObject({ id: readOnlyText, a: text }), toObject({ id: readOnlyText, b: text })] },
          { required: ['id'], oneOf: [toObject({ id: readOnlyText, a: text }), toObject({ id: text, b: text })] }
        ]
      }
    )

    assertEquals(inPlace.toRequest(0), { allOf: [toObject({ bark: text }), {}] })
    assertEquals(inPlace.toRequest(1), { ...toObject({ a: text, b: text }), anyOf: [{ required: ['a'] }, { required: ['b'] }] })
    assertEquals(inPlace.toRequest(2), { oneOf: [toObject({ a: text }), toObject({ b: text })] })
    // A member still has the property without the mark, so the object can still have it.
    assertEquals(inPlace.toRequest(3), { required: ['id'], oneOf: [toObject({ a: text }), toObject({ id: text, b: text })] })
  })

  Deno.test(`${openapi} a property that another member of the allOf has again without the keyword is kept`, () => {
    // A batch patch: the item sends `id` to say which policy it changes.
    const policy = toObject({ id: readOnlyText, name: text, created_on: readOnlyText }, ['id'])
    const again = toObject({ id: text }, ['id'])
    const kept = { allOf: [toObject({ id: readOnlyText, name: text }, ['id']), again] }
    const result = split(
      openapi,
      { Policy: policy, Patch: { allOf: [ref('Policy'), again] }, PatchFirst: { allOf: [again, ref('Policy')] } },
      {
        request: [
          ref('Patch'),
          ref('PatchFirst'),
          // In each order, with the members written in place.
          kept,
          { allOf: [again, toObject({ id: readOnlyText, name: text }, ['id'])] },
          // The member that has it again is in an `allOf` inside the `allOf`.
          { allOf: [ref('Policy'), { allOf: [again] }] },
          // A member of a `oneOf` that has it again does not count.
          { allOf: [toObject({ id: readOnlyText, name: text }, ['id']), { oneOf: [again, toObject({ other: text })] }] }
        ]
      }
    )
    // `Policy` is in place of the `$ref`, because its own request form has no `id`.
    const inPlace = toObject({ id: readOnlyText, name: text }, ['id'])

    assertEquals(result.schemas.Patch, { allOf: [inPlace, again] })
    assertEquals(result.schemas.PatchFirst, { allOf: [again, inPlace] })
    assertStrictEquals(result.toRequest(2), kept)
    assertStrictEquals(result.toRequest(3), at(result.given, 'paths', '/request3', 'post', 'requestBody', 'content', 'application/json', 'schema'))
    assertEquals(result.toRequest(4), { allOf: [inPlace, { allOf: [again] }] })
    assertEquals(result.toRequest(5), { allOf: [toObject({ name: text }), { oneOf: [toObject({}), toObject({ other: text })] }] })

    const secret = { allOf: [toObject({ token: text }, ['token']), toObject({ token: writeOnlyText, name: text })] }
    const response = split(openapi, {}, { response: [secret] })

    assertStrictEquals(response.document, response.given)
  })

  Deno.test(`${openapi} a name that a sibling member leaves out is not in the required of a $ref member`, () => {
    const base = { type: 'object', required: ['id', 'name'], properties: { name: text } }
    const dog = { allOf: [ref('Base'), toObject({ id: readOnlyText, bark: text })] }
    const result = split(openapi, { Base: base, Dog: dog }, { request: [ref('Dog')], response: [ref('Dog')] })

    // The form of `Base` keeps `id` in its `required`, so the request form of `Dog` has `Base` in place without it.
    assertEquals(result.schemas, {
      Base: base,
      DogRequest: { allOf: [{ type: 'object', required: ['name'], properties: { name: text } }, toObject({ bark: text })] },
      DogResponse: dog
    })
  })

  Deno.test(`${openapi} a union whose discriminator names a property that a form leaves out stays as written`, () => {
    const toPet = (kind: string, own: string) =>
      toObject({ kind: { type: 'string', enum: [kind], readOnly: true }, id: readOnlyText, [own]: text }, ['kind', 'id'])
    const pet = { oneOf: [ref('Dog'), ref('Cat')], discriminator: { propertyName: 'kind' } }
    const result = split(
      openapi,
      { Dog: toPet('dog', 'bark'), Cat: toPet('cat', 'purr'), Pet: pet, Record: record },
      { request: [ref('Pet'), ref('Record')], response: [ref('Pet'), ref('Record')] }
    )

    // The union and its members have one model each, and `Record` has its forms.
    assertEquals(Object.keys(result.schemas), ['Dog', 'Cat', 'Pet', 'RecordRequest', 'RecordResponse'])
    assertStrictEquals(result.schemas.Dog, result.given.components.schemas.Dog)
    assertEquals(result.kept, [toKept('Dog', 'discriminator'), toKept('Cat', 'discriminator')])

    // A webhook has the union, and a request has one member: a second run gives the same document.
    const byWebhook = split(openapi, { Dog: toPet('dog', 'bark'), Pet: { ...pet, oneOf: [ref('Dog')] } }, { request: [ref('Dog')], webhook: [ref('Pet')] })

    assertStrictEquals(byWebhook.document, byWebhook.given)
  })

  Deno.test(`${openapi} a discriminator property that a base has as readOnly keeps the union as written`, () => {
    const kind = { type: 'string', readOnly: true }
    // The base has the property, and each schema that the union can be has the base in its `allOf`.
    const byUnion = split(
      openapi,
      {
        Base: toObject({ kind, id: readOnlyText }, ['kind']),
        Dog: { allOf: [ref('Base'), toObject({ bark: text })] },
        Pet: { oneOf: [ref('Dog')], discriminator: { propertyName: 'kind' } }
      },
      { request: [ref('Pet')], response: [ref('Pet')] }
    )

    assertStrictEquals(byUnion.document, byUnion.given)
    assertEquals(byUnion.kept, [toKept('Base', 'discriminator')])

    // A member gets the property from a base that is a union.
    const toKind = (own: string) => toObject({ kind, [own]: text }, ['kind'])
    const byUnionBase = split(
      openapi,
      {
        Puppy: toKind('p'),
        Old: toKind('o'),
        DogBase: { oneOf: [ref('Puppy'), ref('Old')] },
        Dog: { allOf: [ref('DogBase'), toObject({ bark: text })] },
        Cat: toKind('c'),
        Pet: { oneOf: [ref('Dog'), ref('Cat')], discriminator: { propertyName: 'kind' } }
      },
      { request: [ref('Pet')], response: [ref('Pet')] }
    )

    assertStrictEquals(byUnionBase.document, byUnionBase.given)

    // The schema with the discriminator has the property, and each child has that schema in its `allOf`.
    const pet = { ...toObject({ kind, id: readOnlyText }, ['kind']), discriminator: { propertyName: 'kind' } }
    const byBase = split(
      openapi,
      { Pet: pet, Dog: { allOf: [ref('Pet'), toObject({ bark: text })] } },
      { request: [ref('Dog')], response: [ref('Dog')] }
    )

    assertStrictEquals(byBase.document, byBase.given)
    assertEquals(byBase.kept, [toKept('Pet', 'discriminator')])
  })

  // OpenAPI: with no `mapping`, the value of the property is the name of the schema.
  Deno.test(`${openapi} a member of a union with a discriminator keeps its value when it gets forms`, () => {
    const dog = toObject({ kind: text, id: readOnlyText }, ['kind'])
    const cat = toObject({ kind: text }, ['kind'])
    const pet = { oneOf: [ref('Dog'), ref('Cat')], discriminator: { propertyName: 'kind' } }
    const result = split(openapi, { Dog: dog, Cat: cat, Pet: pet }, { request: [ref('Pet')], response: [ref('Pet')] })

    assertEquals(result.schemas.PetRequest, {
      oneOf: [ref('DogRequest'), ref('Cat')],
      discriminator: { propertyName: 'kind', mapping: { Dog: '#/components/schemas/DogRequest' } }
    })
    assertEquals(at(result.schemas.PetResponse, 'discriminator', 'mapping'), { Dog: '#/components/schemas/DogResponse' })

    // A value of the `mapping` that points to a place below a component keeps that component as written.
    const defs = toObject({ id: readOnlyText, dog: toObject({ kind: text }) })
    const below = '#/components/schemas/Defs/properties/dog'
    const byPlace = split(
      openapi,
      { Defs: defs, Pet: { oneOf: [{ $ref: below }], discriminator: { propertyName: 'kind', mapping: { dog: below } } } },
      { request: [ref('Pet'), ref('Defs')], response: [ref('Pet'), ref('Defs')] }
    )

    assertStrictEquals(byPlace.document, byPlace.given)
    assertEquals(byPlace.kept, [toKept('Defs', 'ref-below')])
  })

  Deno.test(`${openapi} a plain property stays when a member of a oneOf marks a property with its name`, () => {
    const union = {
      ...toObject({ id: text }, ['id']),
      oneOf: [toObject({ id: readOnlyText, a: text }), toObject({ b: text })]
    }
    const result = split(openapi, { Record: union }, { request: [ref('Record')], response: [ref('Record')] })

    assertStrictEquals(result.document, result.given)
  })

  Deno.test(`${openapi} a document that gives a new copy of an entry on each read has the same result`, () => {
    const schemas = { Record: record, Owner: toObject({ id: readOnlyText, record: ref('Record') }), Event: toObject({ owner: ref('Owner') }) }
    const uses = { request: [ref('Record'), ref('Owner')], response: [ref('Record')], webhook: [ref('Event')] }
    const toFresh = (container: Record<string, unknown>) =>
      new Proxy(container, {
        get: (target, key) => {
          const value: unknown = Reflect.get(target, key)

          return typeof key === 'string' && typeof value === 'object' && value !== null ? structuredClone(value) : value
        }
      })
    const document = toDocument(openapi, schemas, uses)
    const fresh = { ...document, paths: toFresh(document.paths), components: { schemas: toFresh(document.components.schemas) } }

    assertEquals(
      JSON.parse(JSON.stringify(splitSchemaForms(fresh).document)),
      JSON.parse(JSON.stringify(split(openapi, schemas, uses).document))
    )
  })

  Deno.test(`${openapi} a $ref to a schema whose allOf is marked leaves the property out`, () => {
    const result = split(
      openapi,
      { Id: { allOf: [readOnlyText] }, Record: toObject({ id: ref('Id'), name: text }) },
      { request: [ref('Record')], response: [ref('Record')] }
    )

    assertEquals(result.schemas.RecordRequest, toObject({ name: text }))
  })

  Deno.test(`${openapi} the $refs of the result are those that it has`, () => {
    const result = split(openapi, { Record: record }, { request: [ref('Record')], response: [ref('Record')] })

    assertEquals(result.refs, [ref('RecordRequest'), ref('RecordResponse')])
  })
}

Deno.test('3.0.3 a keyword beside a $ref has no effect in the target of a $ref either', () => {
  const schemas = { Record: toObject({ alias: ref('Alias') }), Alias: { ...ref('Name'), readOnly: true }, Name: text }
  const result = split('3.0.3', schemas, { request: [ref('Record')], response: [ref('Record')] })

  assertStrictEquals(result.document, result.given)
})

Deno.test('3.1.0 a keyword beside a $ref counts in the target of a $ref too', () => {
  const schemas = { Record: toObject({ alias: ref('Alias'), name: text }), Alias: { ...ref('Name'), readOnly: true }, Name: text }
  const result = split('3.1.0', schemas, { request: [ref('Record')], response: [ref('Record')] })

  assertEquals(result.schemas.RecordRequest, toObject({ name: text }))
})

const toMediaTypeDocument = (schema: unknown, withResponse: boolean) => {
  const content = { 'application/json': { $ref: '#/components/mediaTypes/Json' } }

  return toDeepFrozen({
    openapi: '3.2.0',
    info: { title: 't', version: '1' },
    paths: {
      '/records': {
        post: { requestBody: { content }, responses: { '200': { description: 'ok', ...(withResponse ? { content } : {}) } } }
      }
    },
    components: { mediaTypes: { Json: { schema } }, schemas: { Record: record } }
  })
}

Deno.test('3.2.0 a media type of components.mediaTypes that both sides use stays as written, with what it refers to', () => {
  const document = toMediaTypeDocument(ref('Record'), true)

  assertStrictEquals(splitSchemaForms(document).document, document)
})

Deno.test('3.2.0 a media type of components.mediaTypes that one side uses is a position of that side', () => {
  const inline = splitSchemaForms(toMediaTypeDocument(toObject({ id: readOnlyText, name: text }), false))

  assertEquals(inline.changed, [{ pointer: '#/components/mediaTypes/Json/schema', value: toObject({ name: text }) }])
  assertEquals(at(inline.document, 'components', 'mediaTypes', 'Json', 'schema'), toObject({ name: text }))
  assertStrictEquals(splitSchemaForms(inline.document).document, inline.document)

  const byRef = splitSchemaForms(toMediaTypeDocument(ref('Record'), false))

  assertEquals(at(byRef.document, 'components', 'schemas'), { Record: toObject({ name: text }, ['name']) })
})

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

    assertStrictEquals(result.document, result.given)
    assertEquals(result.kept, [toKept('Record', 'no-side')])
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

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  // A form of `Order` would leave out `audit`, and the `$ref` with it. A second run would then give `Record` forms.
  Deno.test(`${openapi} the schema with a $ref to a place below a component stays as written too`, () => {
    const audit = { ...toObject({ name: { $ref: '#/components/schemas/Record/properties/name' } }), readOnly: true }
    const result = split(openapi, { Record: record, Order: toObject({ audit, rec: ref('Record') }) }, { request: [ref('Order')] })

    assertStrictEquals(result.document, result.given)
    assertEquals(result.kept, [toKept('Record', 'ref-below'), toKept('Order', 'ref-below')])
  })

  Deno.test(`${openapi} a union in a union keeps each schema with the discriminator property as written`, () => {
    const kind = { type: 'string', readOnly: true }
    const schemas = {
      Dog: toObject({ kind, a: text }),
      Cat: toObject({ kind: text }),
      Inner: { oneOf: [ref('Dog'), ref('Cat')] },
      Pet: { oneOf: [ref('Inner'), ref('Cat')], discriminator: { propertyName: 'kind' } }
    }
    const result = split(openapi, schemas, { request: [ref('Pet')], response: [ref('Pet')] })

    assertStrictEquals(result.document, result.given)
    assertEquals(result.kept, [toKept('Dog', 'discriminator')])
  })

  // OpenAPI, "Discriminator Object": the children have the base in their `allOf`, and there is no `oneOf`.
  Deno.test(`${openapi} a discriminator on a base keeps each schema with the base in its allOf as written`, () => {
    const kind = { type: 'string', readOnly: true }
    const schemas = {
      Pet: { ...toObject({ kind, n: text }, ['kind']), discriminator: { propertyName: 'kind' } },
      Dog: { allOf: [ref('Pet'), toObject({ kind, bark: text }, ['kind'])] },
      Puppy: { allOf: [ref('Dog'), toObject({ age: text })] }
    }
    const result = split(openapi, schemas, { request: [ref('Puppy'), ref('Pet')], response: [ref('Puppy'), ref('Pet')] })

    assertStrictEquals(result.document, result.given)
    assertEquals(result.kept, [toKept('Pet', 'discriminator'), toKept('Dog', 'discriminator')])
  })

  Deno.test(`${openapi} a discriminator property with the keyword of the other side keeps nothing as written`, () => {
    const member = toObject({ k: writeOnlyText, id: readOnlyText })
    const result = split(openapi, { A: member, U: { oneOf: [ref('A')], discriminator: { propertyName: 'k' } } }, { request: [ref('U')] })

    assertEquals(result.schemas.A, toObject({ k: writeOnlyText }))
    assertEquals(result.kept, [])
  })
}

for (const openapi of ['3.1.0', '3.2.0']) {
  Deno.test(`${openapi} the body of a webhook that an operation refers to stays as written`, () => {
    const schema = toObject({ id: readOnlyText, name: text }, ['id', 'name'])
    const document = toDeepFrozen({
      openapi,
      info: { title: 't', version: '1' },
      paths: { '/a': { post: { requestBody: { $ref: '#/webhooks/h/post/requestBody' }, responses: {} } } },
      webhooks: { h: { post: { requestBody: toJson(schema), responses: {} } } }
    })
    const result = splitSchemaForms(document)

    assertStrictEquals(result.document, document)
    assertEquals(result.kept, [{ pointer: '#/webhooks/h/post/requestBody/content/application~1json/schema', reason: 'no-side' }])
  })
}

Deno.test('3.2.0 a media type that both sides use stays as written, with a reason', () => {
  const content = { 'application/json': { $ref: '#/components/mediaTypes/M' } }
  const document = toDeepFrozen({
    openapi: '3.2.0',
    info: { title: 't', version: '1' },
    paths: { '/a': { post: { requestBody: { content }, responses: { '200': { description: 'ok', content } } } } },
    components: { mediaTypes: { M: { schema: ref('Record') } }, schemas: { Record: record } }
  })
  const result = splitSchemaForms(document)

  assertStrictEquals(result.document, document)
  assertEquals(result.kept, [toKept('Record', 'no-side')])
})

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  // The response has no schema of its own: its header is a `$ref` to a component.
  Deno.test(`${openapi} a component that an operation uses is no place without a side when it has no schema in it`, () => {
    const document = toDeepFrozen({
      openapi,
      info: { title: 't', version: '1' },
      paths: { '/a': { get: { responses: { '200': { $ref: '#/components/responses/R' } } } } },
      components: {
        responses: { R: { description: 'ok', headers: { X: { $ref: '#/components/headers/H' } } } },
        headers: { H: { schema: toObject({ token: writeOnlyText, name: text }) } }
      }
    })
    const result = splitSchemaForms(document)

    assertEquals(at(result.document, 'components', 'headers', 'H', 'schema'), toObject({ name: text }))
    assertEquals(result.kept, [])
  })
}
