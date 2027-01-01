/**
 * The coverage list of Cake Shop Main (`@skmtc/cake-shop/main/coverage`) is
 * the list of the parts of OpenAPI that Skmtc supports. Each feature has a
 * check that a document has it.
 *
 * A parse with no issue does not show that core kept a feature: core can read
 * a keyword and drop it with no report. So this test writes the parse result
 * back out as an OpenAPI document, and runs each check on that document. A
 * feature that the source has and the parse result does not have is a feature
 * that core lost.
 */

import { assertEquals } from '@std/assert'
import * as log from '@std/log'
import main30 from '@skmtc/cake-shop/main/3.0' with { type: 'json' }
import main31 from '@skmtc/cake-shop/main/3.1' with { type: 'json' }
import main32 from '@skmtc/cake-shop/main/3.2' with { type: 'json' }
import { features, toNodes } from '@skmtc/cake-shop/main/coverage'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { Nothing, nothing } from '@/dsl/Nothing.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import type { OasDocument } from '@/oas/document/Document.ts'
import { OasObject } from '@/oas/object/Object.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasResponse } from '@/oas/response/Response.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import { OasUnion } from '@/oas/union/Union.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'

const parse = (document: unknown, name: string): OasDocument => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocumentObject(document, name) },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))

  if (parsed.type !== 'oas') {
    throw new Error('Expected an OpenAPI document')
  }

  return parsed.value
}

const toRecord = <Item>(items: Item[], toKey: (item: Item) => string) =>
  Object.groupBy(items, toKey)

/** The parse result, written back out in the form of an OpenAPI document. */
const toWritten = (parsed: OasDocument) => {
  const paths = Object.entries(toRecord(parsed.operations, ({ path }) => path)).map(
    ([path, operations = []]) => [
      path,
      Object.fromEntries(operations.map(operation => [operation.method, toJsonSchema(operation)]))
    ]
  )

  const webhooks = Object.entries(toRecord(parsed.webhooks, ({ name }) => name)).map(
    ([name, hooks = []]) => [
      name,
      Object.fromEntries(hooks.map(hook => [hook.method, { operationId: omitNothing(hook.operationId) }]))
    ]
  )

  return {
    openapi: parsed.openapi,
    servers: parsed.servers.map(server => toJsonSchema(server)),
    tags: parsed.tags.map(({ name, description, parent }) => ({
      name,
      description: omitNothing(description),
      parent: omitNothing(parent)
    })),
    security: parsed.security.map(requirement => toJsonSchema(requirement)),
    externalDocs: omitNothing(parsed.externalDocs.map(({ url }) => ({ url }))),
    paths: Object.fromEntries(paths),
    webhooks: Object.fromEntries(webhooks),
    components: {
      schemas: Object.fromEntries(
        Object.entries(parsed.components.schemas ?? {}).map(([name, schema]) => [
          name,
          toJsonSchema(schema, { resolve: false })
        ])
      ),
      parameters: Object.fromEntries(
        Object.entries(parsed.components.parameters ?? {}).map(([name, parameter]) => [
          name,
          toJsonSchema(parameter)
        ])
      ),
      securitySchemes: Object.fromEntries(
        Object.entries(parsed.components.securitySchemes ?? {}).map(([name, scheme]) => [
          name,
          scheme.isRef() ? { $ref: scheme.$ref } : toJsonSchema(scheme)
        ])
      )
    }
  }
}

type Nodes = ReturnType<typeof toNodes>

type Subject = {
  parsed: OasDocument
  /** Each object of the parse result, written back out. */
  nodes: Nodes
  /** The names of the component schemas of the source. */
  declared: string[]
}

const toSchemas = ({ components }: OasDocument): OasSchema[] =>
  Object.values(components.schemas ?? {}).map(schema => schema.resolve())

const toObjects = (parsed: OasDocument): OasObject[] =>
  toSchemas(parsed).filter(schema => schema instanceof OasObject)

const toProperties = (parsed: OasDocument) =>
  toObjects(parsed).flatMap(({ properties }) => Object.values(properties ?? {}))

const toProperty = (parsed: OasDocument, schemaName: string, propertyName: string) => {
  const schema = Object.entries(parsed.components.schemas ?? {})
    .find(([name]) => name === schemaName)?.[1]
    .resolve()

  return schema instanceof OasObject ? schema.properties?.[propertyName]?.resolve() : undefined
}

const toResponses = ({ operations }: OasDocument): OasResponse[] =>
  operations.flatMap(({ responses }) => Object.values(responses).map(item => item.resolve()))

const toJsonBodySchema = ({ requestBody }: OasOperation) =>
  requestBody.map(body => body.resolve().content['application/json']?.schema ?? nothing)

/**
 * The features that the parse result has in another form than the document.
 * Each entry says the form that core gives, and checks that form.
 */
const OTHER_FORM: Record<string, (subject: Subject) => boolean> = {
  // Core makes a component of an object in a property, and the property
  // refers to it. The source does not have that component: a reference that
  // the source has, such as `Cake.price`, does not count. The object has
  // properties: a map, such as `Cake.nutrition`, is another feature.
  'nested-object': ({ parsed, declared }) =>
    toProperties(parsed).some(property => {
      const target = property.isRef() && !declared.includes(property.refName) && property.resolve()

      return target instanceof OasObject && Object.keys(target.properties ?? {}).length > 0
    }),

  // `const` is an enum of one value.
  const: ({ nodes }) =>
    nodes.some(({ value }) => Array.isArray(value.enum) && value.enum.length === 1),

  // The type `null` in a list of types is `nullable`.
  'null-type': ({ nodes }) => nodes.some(({ value }) => value.nullable === true),

  // The writer does not write `deprecated` for each type of schema.
  'deprecated-property': ({ parsed }) =>
    toProperties(parsed).some(property => 'deprecated' in property && property.deprecated === true),

  // Core merges the members of an `allOf` into one object: `Customer` has the
  // properties of `Contact` and its own.
  'all-of': ({ parsed }) =>
    toProperty(parsed, 'Customer', 'email') !== undefined &&
    toProperty(parsed, 'Customer', 'id') !== undefined,

  // The writer does not write the discriminator of a union.
  'one-of-discriminator': ({ parsed }) =>
    toSchemas(parsed).some(
      schema =>
        schema instanceof OasUnion &&
        schema.discriminator.map(({ mapping }) => Object.keys(mapping).length > 0).valueOr(false)
    ),

  // `anyOf` and `oneOf` are both a union. Core makes a component of the
  // `anyOf` of `Order.delivery`.
  'any-of': ({ parsed }) => {
    const delivery = toProperty(parsed, 'Order', 'delivery')

    return delivery instanceof OasUnion && delivery.members.length === 2
  },

  // Core makes a component of an object schema in a body, and the body refers
  // to it. The source does not have that component. The request form of a
  // component of the source is not such a schema.
  'inline-schema': ({ parsed, declared }) =>
    parsed.operations.some(operation => {
      return toJsonBodySchema(operation)
        .map(
          schema => schema.resolve() instanceof OasObject && !declared.includes(schema.refName) && schema.form.isNothing()
        )
        .valueOr(false)
    }),

  // An operation holds its path item, and the path item holds the parameters.
  'path-item-parameter': ({ parsed }) =>
    parsed.operations.some(({ pathItem }) => pathItem.map(({ parameters }) => parameters.length > 0).valueOr(false)),

  // The writer does not write the links of a response.
  link: ({ parsed }) =>
    toResponses(parsed).some(({ links }) =>
      Object.values(links).some(link => !Nothing.is(link.resolve().operationId))
    ),

  // The writer does not write the `itemSchema` of a media type.
  'item-schema': ({ parsed }) =>
    toResponses(parsed).some(({ content }) =>
      Object.values(content).some(({ itemSchema }) => !Nothing.is(itemSchema))
    )
}

const toSubject = (source: unknown, name: string): Subject => {
  const parsed = parse(source, name)

  // The JSON round trip removes each key with no value.
  const written: unknown = JSON.parse(JSON.stringify(toWritten(parsed)))

  return { parsed, nodes: toNodes(written), declared: Object.keys(main31.components.schemas) }
}

/** The features of a version that the parse result does not have. */
const toLost = (subject: Subject, version: string) =>
  features
    .filter(({ versions }) => versions.some(item => item === version))
    .filter(({ id, has }) => !(OTHER_FORM[id]?.(subject) ?? has(subject.nodes)))
    .map(({ id }) => id)

for (const [version, source] of Object.entries({ '3.0': main30, '3.1': main31, '3.2': main32 })) {
  Deno.test(`the parse result of Cake Shop Main ${version} has each feature`, () => {
    assertEquals(toLost(toSubject(source, `main.${version}.json`), version), [])
  })
}

type Entry = {
  /** The keys from the root of the document to the entry. */
  path: string[]
  value: unknown
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A copy of a document without the entries that `drop` names, at each depth. */
const without = (value: unknown, drop: (entry: Entry) => boolean, path: string[] = []): unknown => {
  if (Array.isArray(value)) {
    return value.map((item, index) => without(item, drop, [...path, String(index)]))
  }

  if (!isRecord(value)) {
    return value
  }

  return Object.fromEntries(
    Object.entries(value)
      .map(([key, child]) => ({ key, entry: { path: [...path, key], value: child } }))
      .filter(({ entry }) => !drop(entry))
      .map(({ key, entry }) => [key, without(entry.value, drop, entry.path)])
  )
}

const key =
  (name: string) =>
  ({ path }: Entry) =>
    path.at(-1) === name

const isObjectSchema = (value: unknown) =>
  isRecord(value) && value.type === 'object' && isRecord(value.properties)

type Loss = {
  version: '3.1' | '3.2'
  /** The entries of the source that make the feature. */
  drop: (entry: Entry) => boolean
}

/**
 * For each feature with another form: the part of the source that makes it.
 * A check of `OTHER_FORM` reads the parsed classes, so a check that is too
 * wide passes for a document without the feature. The test below removes the
 * part from Main, and the check must then fail.
 */
const LOSS: Record<string, Loss> = {
  'nested-object': {
    version: '3.1',
    drop: ({ path, value }) => path.at(-2) === 'properties' && isObjectSchema(value)
  },
  const: { version: '3.1', drop: key('const') },
  'null-type': {
    version: '3.1',
    drop: ({ value }) => isRecord(value) && Array.isArray(value.type) && value.type.includes('null')
  },
  'deprecated-property': { version: '3.1', drop: key('deprecated') },
  'all-of': { version: '3.1', drop: key('allOf') },
  'one-of-discriminator': { version: '3.1', drop: key('discriminator') },
  'any-of': { version: '3.1', drop: key('anyOf') },
  'inline-schema': {
    version: '3.1',
    drop: ({ path, value }) =>
      path.at(-1) === 'schema' && path.at(-3) === 'content' && isObjectSchema(value)
  },
  'path-item-parameter': {
    version: '3.1',
    drop: ({ path }) => path.length === 3 && path[0] === 'paths' && path[2] === 'parameters'
  },
  link: { version: '3.1', drop: key('links') },
  'item-schema': { version: '3.2', drop: key('itemSchema') }
}

const SOURCES = { '3.1': main31, '3.2': main32 }

for (const [id, { version, drop }] of Object.entries(LOSS)) {
  Deno.test(`the parse result of Main without the part for ${id} does not have it`, () => {
    const subject = toSubject(without(SOURCES[version], drop), `main.${version}.json`)

    assertEquals(toLost(subject, version).includes(id), true)
  })
}

Deno.test('each feature with another form has a test of its loss', () => {
  assertEquals(Object.keys(LOSS), Object.keys(OTHER_FORM))
})

// A check on the written form fails in the same way.
Deno.test('the parse result of Main without `uniqueItems` does not have that feature', () => {
  const subject = toSubject(without(main31, key('uniqueItems')), 'main.3.1.json')

  assertEquals(toLost(subject, '3.1'), ['unique-items'])
})

Deno.test('each feature with another form is a feature of the coverage list', () => {
  const ids = features.map(({ id }) => id)

  assertEquals(
    Object.keys(OTHER_FORM).filter(id => !ids.includes(id)),
    []
  )
})
