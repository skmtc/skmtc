/**
 * What becomes of the schemas that `ParseContext.extractSchema` made
 * components: they go when the part of the document they are from goes, a
 * `$ref` to one reads back for each key, and a schema that a `$ref` of the
 * document points at stays where it is.
 */

import { assert, assertEquals } from '@std/assert'
import { nothing, Present } from '@/dsl/Nothing.ts'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasResponse } from '@/oas/response/Response.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const text = { type: 'string' }
const toObject = (properties: Record<string, unknown>) => ({ type: 'object', properties })
const json = (schema: unknown) => ({ description: 'ok', content: { 'application/json': { schema } } })
const ok = (schema: unknown) => ({ responses: { '200': json(schema) } })

/** A schema that the parser refuses: the default of `parse.not` is an error. */
const refused = { type: 'object', not: { type: 'string' } }
const choice = { type: 'string', enum: ['a', 'b'] }

type DocumentParts = { paths?: Record<string, unknown>; components?: Record<string, unknown> }

const parse = (openapi: string, { paths = {}, components }: DocumentParts) => {
  const context = new ParseContext({
    input: {
      type: 'oas',
      value: toDocumentObject({ openapi, info: { title: 't', version: '1' }, paths, components }, 'the document')
    },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))
  assert(parsed.type === 'oas')

  return {
    context,
    document: parsed.value,
    schemas: new Map<string, OasSchema | OasRef<'schema'>>(Object.entries(parsed.value.components?.schemas ?? {})),
    responses: new Map<string, OasResponse | OasRef<'response'>>(Object.entries(parsed.value.components?.responses ?? {})),
    keys: Object.keys(parsed.value.components?.schemas ?? {}).toSorted(),
    operations: parsed.value.operations.map(({ method, path }) => `${method} ${path}`),
    errors: context.issues.filter(({ level }) => level === 'error').map(({ type, location }) => `${type} ${location}`),
    issues: context.issues.map(({ type }) => type)
  }
}

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} an operation that is removed takes the schemas that are from it`, () => {
    const { keys, operations } = parse(openapi, {
      paths: {
        '/users': {
          post: {
            requestBody: { content: { 'application/json': { schema: toObject({ name: text }) } } },
            ...ok(toObject({ result: ref('Strict'), address: toObject({ city: text }) }))
          }
        },
        '/ping': { get: ok(toObject({ pong: text })) }
      },
      components: { schemas: { Strict: refused } }
    })

    assertEquals(operations, ['get /ping'])
    assertEquals(keys, ['GetApiPingResponse'])
  })

  Deno.test(`${openapi} an operation with a dangling $ref in its response leaves no schema`, () => {
    const { keys, operations } = parse(openapi, {
      paths: { '/users': { get: ok(toObject({ broken: ref('Missing'), address: toObject({ city: text }) })) } }
    })

    assertEquals(operations, [])
    assertEquals(keys, [])
  })

  Deno.test(`${openapi} a path-level parameter that is removed takes its schema`, () => {
    const { keys, operations } = parse(openapi, {
      paths: {
        '/users': {
          parameters: [{ name: 'filter', in: 'query', schema: toObject({ by: ref('Missing') }) }],
          get: ok(text)
        },
        '/ping': { get: ok(text) }
      }
    })

    assertEquals(operations, ['get /ping'])
    // The response of the operation that stays: a response is a component whatever its kind.
    assertEquals(keys, ['GetApiPingResponse'])
  })

  Deno.test(`${openapi} a component that is removed takes the schemas that are from it, and \`extracted\` leaves them out`, () => {
    const { context, keys } = parse(openapi, {
      components: {
        schemas: {
          Broken: toObject({ bad: ref('Missing'), inner: toObject({ a: text }) }),
          // The name has a `/` and a `~`: a JSON Pointer writes them `~1` and `~0`.
          'shared/Hold~er': toObject({ inner: toObject({ bad: ref('Missing') }) }),
          Fine: toObject({ inner: toObject({ a: text }) })
        }
      }
    })

    assertEquals(keys, ['Fine', 'Fine_properties_inner'])
    assertEquals(context.extracted.map(({ key }) => key), ['Fine_properties_inner'])
  })

  Deno.test(`${openapi} a $ref to a schema that is from a removed component is removed with it`, () => {
    const { keys } = parse(openapi, {
      components: {
        schemas: {
          Broken: toObject({ bad: ref('Missing'), inner: toObject({ a: text }) }),
          User: toObject({ inner: ref('Broken_properties_inner') }),
          Fine: toObject({ a: text })
        }
      }
    })

    assertEquals(keys, ['Fine'])
  })

  Deno.test(`${openapi} a $ref to a schema that is from a removed operation is removed with it`, () => {
    // The trap: the schema of `address` goes with its operation, and `User` would keep a `$ref` that names nothing.
    const toKeys = (broken: unknown) =>
      parse(openapi, {
        paths: { '/users': { get: ok(toObject({ broken, address: toObject({ city: text }) })) } },
        components: {
          schemas: {
            Strict: refused,
            User: toObject({ home: ref('GetApiUsersResponse_properties_address') }),
            Fine: toObject({ a: text })
          }
        }
      }).keys

    // The operation holds a `$ref` that names nothing.
    assertEquals(toKeys(ref('Missing')), ['Fine'])
    // The operation uses a component that is removed.
    assertEquals(toKeys(ref('Strict')), ['Fine'])
  })

  Deno.test(`${openapi} a $ref to a schema that is from a removed ref target is removed with it`, () => {
    const { keys } = parse(openapi, {
      components: {
        schemas: {
          Strict: refused,
          // `owner` is the target of a `$ref`, and it uses a component that is removed.
          Pet: toObject({ owner: toObject({ strict: ref('Strict'), home: toObject({ city: text }) }) }),
          Other: toObject({ o: { $ref: '#/components/schemas/Pet/properties/owner' } }),
          User: toObject({ home: ref('Pet_properties_owner_properties_home') }),
          Fine: toObject({ a: text })
        }
      }
    })

    assertEquals(keys, ['Fine'])
  })

  Deno.test(`${openapi} a parameter of a removed operation stays for the operation that has a $ref to it, with its schemas`, () => {
    // The trap: the schemas are from `GET /pets`, which is removed. `GET /dogs` uses them through the parameter.
    const filter = {
      name: 'filter',
      in: 'query',
      content: { 'application/json': { schema: toObject({ by: toObject({ field: choice }) }) } }
    }
    const { keys, operations } = parse(openapi, {
      paths: {
        '/pets': { get: { parameters: [filter], ...ok(ref('Missing')) } },
        '/dogs': { get: { parameters: [{ $ref: '#/paths/~1pets/get/parameters/0' }], ...ok(toObject({ ok: text })) } }
      }
    })

    assertEquals(operations, ['get /dogs'])
    assertEquals(keys, [
      'GetApiDogsResponse',
      'GetApiPetsFilterParam',
      'GetApiPetsFilterParam_properties_by',
      'GetApiPetsFilterParam_properties_by_properties_field'
    ])
  })

  Deno.test(`${openapi} a key with a \`/\` is written as a JSON Pointer in its $ref, so the ref reads back`, () => {
    const { responses, keys, operations, issues } = parse(openapi, {
      paths: { '/users': { get: { responses: { '404': { $ref: '#/components/responses/errors~1NotFound' } } } } },
      components: { responses: { 'errors/NotFound': json(toObject({ message: text })) } }
    })
    const schema = responses.get('errors/NotFound')?.resolve().toSchema().valueOr(undefined)

    assertEquals(keys, ['errors/NotFoundResponse'])
    assertEquals(operations, ['get /users'])
    assertEquals(issues, [])
    assert(schema?.isRef())
    assertEquals(schema.$ref, '#/components/schemas/errors~1NotFoundResponse')
    assertEquals(schema.resolve().type, 'object')
  })

  Deno.test(`${openapi} a key with a \`%\` is written \`%25\` in its $ref, so the ref reads back`, () => {
    const { responses, keys, issues } = parse(openapi, {
      components: { responses: { '100%': json(toObject({ message: text })) } }
    })
    const schema = responses.get('100%')?.resolve().toSchema().valueOr(undefined)

    assertEquals(keys, ['100%Response'])
    assertEquals(issues, [])
    assert(schema?.isRef())
    assertEquals(schema.$ref, '#/components/schemas/100%25Response')
    assertEquals(schema.resolve().type, 'object')
  })

  Deno.test(`${openapi} a schema that a $ref points at stays where it is, and its position has that $ref`, () => {
    const pointer = '#/components/schemas/Pet/properties/owner'
    const { schemas, keys, issues } = parse(openapi, {
      components: {
        schemas: {
          Pet: toObject({ owner: toObject({ name: text, home: toObject({ city: text }) }) }),
          Other: toObject({ o: { $ref: pointer } })
        }
      }
    })
    const pet = schemas.get('Pet')

    // `owner` is one schema, the target of the `$ref`. It is no component beside that.
    assertEquals(keys, ['Other', 'Pet', 'Pet_properties_owner_properties_home'])
    assertEquals(issues, [])
    assert(pet !== undefined && !pet.isRef() && pet.type === 'object')

    const owner = pet.properties?.owner
    assert(owner?.isRef())
    assertEquals(owner.$ref, pointer)

    const target = owner.resolve()
    assert(target.type === 'object')
    assertEquals(Object.keys(target.properties ?? {}), ['name', 'home'])
  })

  Deno.test(`${openapi} a $ref target with a \`%\` in its pointer has that $ref with \`%25\`, so the ref reads back`, () => {
    const pointer = '#/components/schemas/Pet/properties/100%25'
    const { schemas, keys, issues } = parse(openapi, {
      components: {
        schemas: { Pet: toObject({ '100%': toObject({ name: text }) }), Other: toObject({ o: { $ref: pointer } }) }
      }
    })
    const pet = schemas.get('Pet')

    assertEquals(keys, ['Other', 'Pet'])
    assertEquals(issues, [])
    assert(pet !== undefined && !pet.isRef() && pet.type === 'object')

    const rate = pet.properties?.['100%']
    assert(rate?.isRef())
    assertEquals(rate.$ref, pointer)
    assertEquals(rate.resolve().type, 'object')
  })

  Deno.test(`${openapi} an error in a schema that a $ref points at removes each place that uses it, also the place that has it`, () => {
    // The rule is that of a component: an error in it removes the component, and what uses it.
    // A schema that a `$ref` points at is a model that each of its places uses. The tests are the specification.
    const users = { get: ok(toObject({ id: text, extra: { anyOf: [] } })) }
    const user = { get: ok({ $ref: '#/paths/~1users/get/responses/200/content/application~1json/schema' }) }
    const ping = { get: ok(text) }
    const shared = parse(openapi, { paths: { '/users': users, '/users/{id}': user, '/ping': ping } })
    const inline = parse(openapi, { paths: { '/users': users, '/ping': ping } })
    const schema = 'get:responses:200:content:application/json:schema'

    assertEquals(shared.operations, ['get /ping'])
    assertEquals(shared.errors, [
      `INVALID_SCHEMA TEST:paths:/users:${schema}:properties:extra`,
      `INVALID_DEPENDENCY_REF TEST:paths:/users:${schema}`,
      `INVALID_DEPENDENCY_REF TEST:paths:/users/{id}:${schema}`
    ])
    // With no `$ref` to it, the schema is inline in its operation, and only the property goes.
    assertEquals(inline.operations, ['get /users', 'get /ping'])
    assertEquals(inline.errors, [`INVALID_SCHEMA TEST:paths:/users:${schema}:properties:extra`])
  })

  Deno.test(`${openapi} an object that holds itself does not stop the parse`, () => {
    // A recursive anchor in YAML gives an object that holds itself.
    const example: Record<string, unknown> = { name: 'a' }
    example.self = example

    const { keys, operations, errors } = parse(openapi, {
      paths: {
        '/pets': {
          get: {
            responses: {
              '200': { description: 'ok', content: { 'application/json': { schema: toObject({ id: text }), example } } }
            }
          }
        }
      }
    })

    assertEquals(operations, ['get /pets'])
    assertEquals(keys, ['GetApiPetsResponse'])
    assertEquals(errors, [])
  })

  Deno.test(`${openapi} a scalar or a schema with no type under \`*/*\` is not read as JSON, and an object is`, () => {
    const toContent = (schema: unknown) => {
      const { document, issues } = parse(openapi, {
        paths: { '/health': { get: { responses: { '200': { description: 'ok', content: { '*/*': { schema } } } } } } }
      })

      return { content: document.operations[0]?.toSuccessResponse().map(response => response.resolve().toJsonContent()), issues }
    }

    const choice = toContent({ type: 'string', enum: ['UP', 'DOWN'] })
    const plain = toContent(text)
    const flag = toContent({ type: 'boolean' })
    const untyped = toContent({})
    const object = toContent(toObject({ a: text }))

    // The enum is a component, and the body is a string as before: the parser reads no JSON from it.
    assertEquals(choice.content, nothing)
    assertEquals(choice.issues, plain.issues)
    assertEquals(choice.issues, ['NO_JSON_MEDIA_TYPE'])
    assertEquals(flag, { content: nothing, issues: ['NO_JSON_MEDIA_TYPE'] })
    assertEquals(untyped, { content: nothing, issues: ['NO_JSON_MEDIA_TYPE'] })
    assertEquals(object.content?.map(({ mediaType }) => mediaType), new Present('*/*'))
    assertEquals(object.issues, ['WILDCARD_MEDIA_TYPE'])
  })
}
