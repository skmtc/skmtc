/**
 * `OasRef.extracted` tells a schema that the parser extracted from an
 * inline position from one that the document's author named. Each test is
 * one row of the table in skmtc/skmtc#748.
 */
import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { extractInlineSchemas } from '@/extract/extractInlineSchemas.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { run, toDocument } from '@/test/dumpRun.ts'
import type { OasDocument } from '@/oas/document/Document.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import { toRefParseContextStub } from '@/test/mockParseContext.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { CustomValue } from '@/dsl/CustomValue.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import type { RefName } from '@/types/RefName.ts'
import type { SystemSettings } from '@/types/Settings.ts'

const text = { type: 'string' }
const choice = { type: 'string', enum: ['a', 'b'] }
const toObject = (properties: Record<string, unknown>) => ({ type: 'object', properties })
const json = (schema: unknown) => ({ 'application/json': { schema } })
const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })

/** A document with an inline schema in each kind of place, and a component that has the key the body of `POST /users` wants. */
const toSource = (openapi: string) => ({
  openapi,
  info: { title: 'Extracted', version: '1' },
  paths: {
    '/users': {
      get: {
        parameters: [{ name: 'status', in: 'query', schema: choice }],
        responses: {
          '200': {
            description: 'ok',
            headers: { 'X-Rate': { schema: choice } },
            content: json({ type: 'array', items: toObject({ id: text }) })
          }
        }
      },
      post: {
        requestBody: { content: json(toObject({ name: text })) },
        responses: { '201': { description: 'made', content: json(toObject({ id: text })) } }
      }
    }
  },
  components: {
    schemas: {
      CreateApiUsersBody: toObject({ taken: text }),
      A: toObject({ a: text }),
      B: toObject({ b: text }),
      Shared: toObject({ inner: toObject({ x: text }) }),
      Pet: toObject({
        owner: toObject({ name: text }),
        role: choice,
        size: { oneOf: [text, { type: 'number' }] },
        both: { allOf: [schemaRef('A'), schemaRef('B')] },
        shared: { $ref: '#/components/schemas/Shared/properties/inner' }
      }),
      Merged: { allOf: [schemaRef('A'), toObject({ owner: toObject({ name: text }) })] }
    }
  }
})

/** The parsed document. */
const toParsed = (source: unknown, system?: SystemSettings): OasDocument => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocumentObject(source, 'the document') },
    logger: log.getLogger(),
    silent: true,
    system
  })

  return context.parse(new StackTrail(['parse'])).value
}

const toOperation = (document: OasDocument, method: string, path: string): OasOperation => {
  const operation = document.operations.find(each => each.method === method && each.path === path)

  assert(operation !== undefined, `no ${method} ${path}`)

  return operation
}

/** A schema position that holds a ref. */
const toRef = (schema: OasSchema | OasRef<'schema'> | CustomValue | undefined): OasRef<'schema'> => {
  assert(schema?.isRef(), 'not a ref')

  return schema
}

const toComponent = (document: OasDocument, name: string) => document.components.schemas[name as RefName]

/** The property `name` of the object component `component`. */
const toProperty = (document: OasDocument, component: string, name: string): OasSchema | OasRef<'schema'> | CustomValue | undefined => {
  const schema = toComponent(document, component)

  assert(schema !== undefined && !schema.isRef() && schema.type === 'object', `${component} is not an object`)

  return schema.properties[name]
}

/** The answer for a reference to the component schema `key`, made as the parser makes one. */
const isExtractedKey = (document: OasDocument, key: string): boolean =>
  new OasRef(
    { refType: 'schema', $ref: `#/components/schemas/${key}` },
    toRefParseContextStub({ type: 'oas', value: document })
  ).origin !== 'document'

const openapis = ['3.0.3', '3.1.0', '3.2.0']

for (const openapi of openapis) {
  const document = toParsed(toSource(openapi))

  Deno.test(`${openapi} a schema extracted from a request body, a response, a parameter or a header is extracted`, () => {
    const get = toOperation(document, 'get', '/users')
    const post = toOperation(document, 'post', '/users')
    const ok = get.responses['200']?.resolve()

    const refs = [
      post.requestBody.map(body => body.resolve().toSchema()).valueOr(undefined),
      post.responses['201']?.resolve().toSchema().valueOr(undefined),
      get.parameters[0]?.resolve().toSchema(),
      ok?.headers?.['X-Rate']?.resolve().toSchema()
    ].map(toRef)

    assertEquals(
      refs.map(ref => [ref.refName, ref.origin !== 'document', isExtractedKey(document, ref.refName)]),
      [
        ['CreateApiUsersBody2', true, true],
        ['CreateApiUsersResponse', true, true],
        ['GetApiUsersStatusParam', true, true],
        ['GetApiUsersResponseXRateHeader', true, true]
      ]
    )
  })

  Deno.test(`${openapi} a schema extracted from inside a component is extracted`, () => {
    const owner = toRef(toProperty(document, 'Pet', 'owner'))

    assertEquals([owner.refName, owner.origin !== 'document'], ['Pet_properties_owner', true])
  })

  Deno.test(`${openapi} an extracted enum, union and intersection, and the extracted items of an array, are extracted`, () => {
    // The response is a component: an array, with its items a component too.
    const items = toOperation(document, 'get', '/users').responses['200']?.resolve().toSchema().valueOr(undefined)?.resolve()

    assert(items !== undefined && items.type === 'array', 'not an array')

    // An `allOf` of two refs stays an intersection under `parse.intersections: 'all'`.
    const intersections = toParsed(toSource(openapi), { intersections: 'all' })
    const refs = [
      ...['role', 'size'].map(name => toRef(toProperty(document, 'Pet', name))),
      toRef(toProperty(intersections, 'Pet', 'both')),
      toRef(items.items)
    ]

    assertEquals(
      refs.map(ref => [ref.refName, ref.resolve().type, ref.origin !== 'document']),
      [
        ['Pet_properties_role', 'string', true],
        ['Pet_properties_size', 'union', true],
        ['Pet_properties_both', 'intersection', true],
        ['GetApiUsersResponse_items', 'object', true]
      ]
    )
  })

  Deno.test(`${openapi} a schema that the parser made from others, with no position in the document, is extracted`, () => {
    const owner = toRef(toProperty(document, 'Merged', 'owner'))

    assertEquals([owner.refName, owner.origin !== 'document'], ['Merged_allOf_properties_owner', true])
  })

  Deno.test(`${openapi} a member of a union that the parser merged with the keywords next to it is extracted`, () => {
    // `required` and `properties` next to the `anyOf` are merged into each member, so each member is a new schema.
    const owner = { required: ['name'], properties: { name: text }, anyOf: [schemaRef('A'), toObject({ b: text })] }
    const source = toSource(openapi)
    const parsed = toParsed({ ...source, components: { schemas: { ...source.components.schemas, Holder: toObject({ owner }) } } })
    const union = toRef(toProperty(parsed, 'Holder', 'owner')).resolve()

    assert(union.type === 'union', 'not a union')

    assertEquals(
      union.members.map(member => [toRef(member).refName, toRef(member).origin !== 'document']),
      [
        ['Holder_properties_owner_anyOf_merged_0', true],
        ['Holder_properties_owner_anyOf_merged_1', true]
      ]
    )
  })

  Deno.test(`${openapi} a component that the document has is not extracted`, () => {
    const pets = toDocument({
      ...toSource(openapi),
      paths: { '/pets': { get: { responses: { '200': { description: 'ok', content: json(schemaRef('Pet')) } } } } }
    })
    const parsed = toParsed(pets)
    const pet = toRef(toOperation(parsed, 'get', '/pets').responses['200']?.resolve().toSchema().valueOr(undefined))

    assertEquals(pet.origin !== 'document', false)
    assertEquals(
      ['CreateApiUsersBody', 'A', 'B', 'Shared', 'Pet', 'Merged'].map(key => isExtractedKey(parsed, key)),
      [false, false, false, false, false, false]
    )
  })

  Deno.test(`${openapi} a place inside a schema that a $ref points at is not extracted`, () => {
    const shared = toRef(toProperty(document, 'Pet', 'shared'))

    assertEquals([shared.$ref, shared.origin !== 'document'], ['#/components/schemas/Shared/properties/inner', false])
    assertEquals(isExtractedKey(document, 'Shared_properties_inner'), false)
  })

  Deno.test(`${openapi} a $ref that names nothing is not extracted, and does not throw`, () => {
    const source = toSource(openapi)
    const parsed = toParsed(
      { ...source, components: { schemas: { ...source.components.schemas, Loose: toObject({ dangling: schemaRef('Nowhere') }) } } },
      { danglingRefs: ['schema'] }
    )
    const dangling = toRef(toProperty(parsed, 'Loose', 'dangling'))

    assertEquals([dangling.refName, dangling.origin !== 'document'], ['Nowhere', false])
  })

  Deno.test(`${openapi} a reference to a component that is not a schema is not extracted`, () => {
    const parsed = toParsed({
      ...toSource(openapi),
      paths: { '/pets': { get: { responses: { '200': { $ref: '#/components/responses/Ok' } } } } },
      components: { responses: { Ok: { description: 'ok', content: json(toObject({ id: text })) } } }
    })
    const ok = toOperation(parsed, 'get', '/pets').responses['200']

    assert(ok?.isRef(), 'not a ref')
    assertEquals([ok.refName, ok.origin !== 'document'], ['Ok', false])
  })

  Deno.test(`${openapi} the document's CreateApiUsersBody is not extracted, and the body of POST /users, CreateApiUsersBody2, is`, () => {
    const body = toRef(toOperation(document, 'post', '/users').requestBody.map(body => body.resolve().toSchema()).valueOr(undefined))

    assertEquals(body.refName, 'CreateApiUsersBody2')
    assertEquals([isExtractedKey(document, 'CreateApiUsersBody'), body.origin !== 'document'], [false, true])
  })

  Deno.test(`${openapi} a copy of a reference gives the answer of the reference`, () => {
    const owner = toRef(toProperty(document, 'Pet', 'owner'))
    const shared = toRef(toProperty(document, 'Pet', 'shared'))

    assertEquals([owner.clone().origin !== 'document', owner.clone(shared).origin !== 'document'], [true, true])
    assertEquals(shared.clone().origin !== 'document', false)
  })

  Deno.test(`${openapi} a schema that the parser removed with what it was in has no record`, () => {
    // A `$ref` that names nothing removes what holds it: the operation `POST /broken` and the component `Broken`.
    const broken = toObject({ owner: toObject({ name: text }), gone: schemaRef('Missing') })
    const source = {
      ...toSource(openapi),
      paths: {
        '/broken': {
          post: { requestBody: { content: json(broken) }, responses: { '204': { description: 'ok' } } }
        }
      },
      components: { schemas: { Broken: broken } }
    }
    const removed = ['CreateApiBrokenBody', 'CreateApiBrokenBody_properties_owner', 'Broken_properties_owner']
    const kept = toParsed(source, { danglingRefs: ['schema'] })
    const parsed = toParsed(source)

    // With the `$ref` kept, the parser extracts the three.
    assertEquals(removed.map(key => isExtractedKey(kept, key)), [true, true, true])
    assertEquals(parsed.operations.length, 0)
    assertEquals(removed.map(key => [toComponent(parsed, key) === undefined, isExtractedKey(parsed, key)]), [
      [true, false],
      [true, false],
      [true, false]
    ])
  })

  Deno.test(`${openapi} a document that extractInlineSchemas wrote has the moved schemas as components with the marker, and they are extracted`, () => {
    const step = extractInlineSchemas({ document: toDocumentObject(toSource(openapi), 'the document') })
    const parsed = toParsed(step.document)
    const owner = toRef(toProperty(parsed, 'Pet', 'owner'))

    assert(step.extracted.some(({ key }) => key === 'Pet_properties_owner'), 'the step did not move Pet.owner')
    assertEquals([owner.refName, owner.origin !== 'document'], ['Pet_properties_owner', true])
    assertEquals(
      step.extracted.map(({ key }) => isExtractedKey(parsed, key)),
      step.extracted.map(() => true)
    )
    // The parser reads the marker itself: a generator does not get it as an extension of the schema.
    assertEquals(JSON.stringify(owner.resolve()).includes('x-skmtc-extracted'), false)
    // The step leaves a schema that the parser made from others, so the parser extracts it again.
    assertEquals(toRef(toProperty(parsed, 'Merged', 'owner')).origin !== 'document', true)
  })

  Deno.test(`${openapi} a run that gives files early gives the answers of a run that does not`, () => {
    /** At each model step: the answer for the model's ref, for `Pet.owner`, and the `Pet` object that the step read. */
    const toAnswers = (onArtifact?: () => void) => {
      const answers: [string, boolean, boolean][] = []
      const pets: (OasSchema | OasRef<'schema'> | undefined)[] = []
      const read = (context: GenerateContextType) => {
        assert(context.document.type === 'oas')

        return context.document.value.components.schemas['Pet' as RefName]
      }

      run({
        document: toDocument(toSource(openapi)),
        onArtifact,
        onModel: ({ ref, context }) => {
          const pet = read(context)
          const owner = pet !== undefined && !pet.isRef() && pet.type === 'object' ? pet.properties.owner : undefined

          pets.push(pet)
          answers.push([
            ref.refName,
            isExtractedKey(context.document.value, ref.refName),
            owner?.isRef() === true && owner.origin !== 'document'
          ])
        }
      })

      return { answers, pets }
    }

    const plain = toAnswers()
    const early = toAnswers(() => {})

    assertEquals(early.answers, plain.answers)
    assertEquals(
      plain.answers.filter(([, extracted]) => extracted).map(([name]) => name).toSorted(),
      [
        'CreateApiUsersBody2',
        'CreateApiUsersResponse',
        'GetApiUsersResponse',
        'GetApiUsersResponseXRateHeader',
        'GetApiUsersResponse_items',
        'GetApiUsersStatusParam',
        'Merged_allOf_properties_owner',
        'Pet_properties_both',
        'Pet_properties_owner',
        'Pet_properties_role',
        'Pet_properties_size'
      ]
    )
    assert(plain.answers.every(([, , owner]) => owner))
    // The run that gives files early lets `Pet` go and builds it again when a later step reads it.
    assertEquals(new Set(plain.pets).size, 1)
    assert(new Set(early.pets).size > 1, 'Pet was not built again')
  })
}

// Webhooks are in OpenAPI 3.1 and 3.2.
for (const openapi of ['3.1.0', '3.2.0']) {
  Deno.test(`${openapi} a schema extracted from the body of a webhook is extracted`, () => {
    const parsed = toParsed({
      ...toSource(openapi),
      webhooks: {
        ping: { post: { requestBody: { content: json(toObject({ at: text })) }, responses: { '200': { description: 'ok' } } } }
      }
    })
    const webhook = parsed.webhooks.find(({ name, method }) => name === 'ping' && method === 'post')
    const body = toRef(webhook?.toPayloadSchema().valueOr(undefined))

    assertEquals(body.origin !== 'document', true)
  })
}
